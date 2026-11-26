const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');
const { app } = require('electron');

const GITHUB_OWNER = 'flyingenes';
const GITHUB_REPO = 'wipe-launcher';
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

let activeDownloadRequest = null;
let lastDownloadedFilePath = null;
let lastUpdateMeta = null;

/**
 * Extracts numeric semver tuple from strings like "v11.0.0", "WIPE V12", "11.2.1".
 */
function parseVersionTuple(raw) {
  if (!raw) return [0, 0, 0];
  const str = String(raw).trim();
  const semverMatch = str.match(/v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (!semverMatch) return [0, 0, 0];
  return [
    parseInt(semverMatch[1] || '0', 10),
    parseInt(semverMatch[2] || '0', 10),
    parseInt(semverMatch[3] || '0', 10),
  ];
}

function formatVersionLabel(raw) {
  const [maj, min, pat] = parseVersionTuple(raw);
  if (maj === 0 && min === 0 && pat === 0) return String(raw || '0.0.0');
  return `${maj}.${min}.${pat}`;
}

function compareVersions(a, b) {
  const va = parseVersionTuple(a);
  const vb = parseVersionTuple(b);
  for (let i = 0; i < 3; i++) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

function isPortableRuntime() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
}

// ---------------------------------------------------------------------------
// Build identity: every build is stamped (scripts/stamp-build.js) with a
// timestamp and every release publishes the same stamp in its notes as
// `<!-- wipe-build: ISO -->`. A newer stamp means a newer build, even when the
// version number is identical, so even the smallest code change is detected.
// ---------------------------------------------------------------------------
function readLocalBuildTime() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'build-info.json'), 'utf8');
    const t = Date.parse(JSON.parse(raw).builtAt);
    return Number.isNaN(t) ? 0 : t;
  } catch (_) {
    return 0; // dev run / unstamped build
  }
}

function parseBuildMarker(body) {
  const m = /<!--\s*wipe-build:\s*([0-9T:.\-+Z]+)\s*-->/i.exec(body || '');
  if (!m) return 0;
  const t = Date.parse(m[1]);
  return Number.isNaN(t) ? 0 : t;
}

function stripBuildMarker(body) {
  return String(body || '').replace(/<!--\s*wipe-build:[^>]*-->/gi, '');
}

function evaluateUpdate({ currentVersion, localBuildTime, remoteTag, remoteBody }) {
  const latestVersion = formatVersionLabel(remoteTag);
  const cmp = compareVersions(latestVersion, currentVersion);
  const remoteBuildTime = parseBuildMarker(remoteBody);
  if (cmp > 0) return { hasUpdate: true, reason: 'version', latestVersion, remoteBuildTime };
  if (cmp === 0 && localBuildTime && remoteBuildTime && remoteBuildTime - localBuildTime > 1000) {
    return { hasUpdate: true, reason: 'build', latestVersion, remoteBuildTime };
  }
  return { hasUpdate: false, reason: '', latestVersion, remoteBuildTime };
}

function fetchJson(url, redirects = 0, family = 4) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) {
      return reject(new Error('Too many redirects while checking updates.'));
    }

    const client = url.startsWith('https') ? https : http;
    const req = client.get(
      url,
      {
        family: family || undefined,
        headers: {
          'User-Agent': `WIPE-Launcher/${app.getVersion()} (Windows-x64)`,
          Accept: 'application/vnd.github+json',
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          return fetchJson(nextUrl, redirects + 1, family).then(resolve, reject);
        }

        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (res.statusCode === 404) {
            return resolve(null);
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`GitHub API responded with HTTP ${res.statusCode}`));
          }
          try {
            resolve(JSON.parse(raw));
          } catch (e) {
            reject(new Error('Invalid JSON received from update server.'));
          }
        });
      }
    );

    // Some networks hang on IPv6-first resolution (GitHub then never answers).
    // Force IPv4 first; if that fails, retry once with the system default.
    const fail = (err) => {
      if (family === 4) return fetchJson(url, redirects, 0).then(resolve, reject);
      reject(err);
    };
    req.on('error', fail);
    req.setTimeout(8000, () => {
      req.destroy(new Error('Update check timed out.'));
    });
  });
}

function pickReleaseAsset(assets, portable) {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const exes = assets.filter(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.exe') &&
      !a.name.toLowerCase().endsWith('.blockmap')
  );
  if (exes.length === 0) return null;

  const isInstallerName = (name) => /setup|install/i.test(name);

  if (portable) {
    return exes.find((a) => !isInstallerName(a.name)) || exes[0];
  }
  return exes.find((a) => isInstallerName(a.name)) || exes[0];
}

async function checkForUpdates() {
  const currentVersion = app.getVersion();
  const portable = isPortableRuntime();

  const release = await fetchJson(RELEASES_API_URL);
  const [maj, min] = parseVersionTuple(currentVersion);
  if (!release || !release.tag_name) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      tagName: `v${currentVersion}`,
      releaseName: `WIPE V${maj || 11}${min ? `.${min}` : ''}`,
      releaseNotes: '',
      releaseUrl: RELEASES_PAGE_URL,
      isPortable: portable,
      asset: null,
    };
  }

  const remoteTag = release.tag_name;
  const rawBody = release.body || '';
  const verdict = evaluateUpdate({
    currentVersion,
    localBuildTime: readLocalBuildTime(),
    remoteTag: remoteTag || release.name,
    remoteBody: rawBody,
  });
  const { hasUpdate, latestVersion } = verdict;
  const asset = pickReleaseAsset(release.assets, portable);

  const info = {
    hasUpdate,
    updateReason: verdict.reason, // 'version' | 'build' | ''
    currentVersion,
    latestVersion,
    tagName: remoteTag,
    releaseName: release.name || `WIPE ${remoteTag.toUpperCase()}`,
    releaseNotes: stripBuildMarker(rawBody).trim(),
    releaseUrl: release.html_url || RELEASES_PAGE_URL,
    publishedAt: release.published_at || null,
    isPortable: portable,
    asset: asset
      ? {
          name: asset.name,
          size: asset.size || 0,
          downloadUrl: asset.browser_download_url,
        }
      : null,
  };

  lastUpdateMeta = info;
  return info;
}

function resolveDownloadDestination(assetName) {
  const safeName = path.basename(assetName || 'WIPE-Update-Setup.exe').replace(/[<>:"/\\|?*]+/g, '_');

  if (isPortableRuntime() && process.env.PORTABLE_EXECUTABLE_DIR) {
    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    const runningExe = process.env.PORTABLE_EXECUTABLE_FILE || '';
    const candidate = path.join(portableDir, safeName);
    try {
      fs.accessSync(portableDir, fs.constants.W_OK);
      if (path.resolve(candidate).toLowerCase() === path.resolve(runningExe).toLowerCase()) {
        const ext = path.extname(safeName);
        const base = path.basename(safeName, ext);
        return path.join(portableDir, `${base}-New${ext}`);
      }
      return candidate;
    } catch (_) {
      // Fall through to temp directory if portable folder is read-only
    }
  }

  const tempUpdateDir = path.join(os.tmpdir(), 'wipe-launcher-updates');
  if (!fs.existsSync(tempUpdateDir)) {
    fs.mkdirSync(tempUpdateDir, { recursive: true });
  }
  return path.join(tempUpdateDir, safeName);
}

function downloadAssetInternal(downloadUrl, assetName, onProgress, redirects = 0, family = 4) {
  return new Promise((resolve, reject) => {
    if (!downloadUrl) return reject(new Error('No update asset URL available.'));
    if (redirects > 8) return reject(new Error('Too many redirects while downloading update.'));

    const destPath = resolveDownloadDestination(assetName);
    const tmpPath = `${destPath}.part`;
    const client = downloadUrl.startsWith('https') ? https : http;
    let settled = false;
    let fileStream = null;

    const cleanupFailure = (err) => {
      if (settled) return;
      settled = true;
      activeDownloadRequest = null;
      const removePart = () => {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (_) {}
        reject(err);
      };
      if (fileStream) {
        fileStream.destroy();
        setTimeout(removePart, 120);
      } else {
        removePart();
      }
    };

    const req = client.get(
      downloadUrl,
      {
        family: family || undefined,
        headers: {
          'User-Agent': `WIPE-Launcher/${app.getVersion()} (Windows-x64)`,
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          settled = true;
          const nextUrl = new URL(res.headers.location, downloadUrl).toString();
          return downloadAssetInternal(nextUrl, assetName, onProgress, redirects + 1, family).then(resolve, reject);
        }

        if (res.statusCode !== 200) {
          res.resume();
          return cleanupFailure(new Error(`Update download failed (HTTP ${res.statusCode}).`));
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let transferredBytes = 0;
        const startedAt = Date.now();
        let lastEmit = 0;

        fileStream = fs.createWriteStream(tmpPath);

        res.on('data', (chunk) => {
          transferredBytes += chunk.length;
          const now = Date.now();
          if (onProgress && (now - lastEmit >= 75 || transferredBytes === totalBytes)) {
            lastEmit = now;
            const elapsedSec = Math.max(0.15, (now - startedAt) / 1000);
            const speedBytesPerSec = transferredBytes / elapsedSec;
            const percent = totalBytes > 0 ? Math.min(100, Math.round((transferredBytes / totalBytes) * 100)) : 0;
            onProgress({
              percent,
              transferredBytes,
              totalBytes,
              speedBytesPerSec,
            });
          }
        });

        res.on('aborted', () => cleanupFailure(new Error('Update download connection was aborted.')));
        res.on('error', cleanupFailure);
        fileStream.on('error', cleanupFailure);

        fileStream.on('close', () => {
          if (settled) return;
          if (totalBytes > 0 && transferredBytes !== totalBytes) {
            return cleanupFailure(new Error('Update download ended before completion.'));
          }
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            fs.renameSync(tmpPath, destPath);
          } catch (e) {
            return cleanupFailure(e);
          }
          settled = true;
          activeDownloadRequest = null;
          lastDownloadedFilePath = destPath;
          if (onProgress) {
            onProgress({
              percent: 100,
              transferredBytes,
              totalBytes: totalBytes || transferredBytes,
              speedBytesPerSec: 0,
            });
          }
          resolve({ filePath: destPath });
        });

        res.pipe(fileStream);
      }
    );

    activeDownloadRequest = req;
    req.on('error', cleanupFailure);
    req.setTimeout(60000, () => {
      req.destroy(new Error('Update download timed out.'));
    });
  });
}

async function downloadUpdateAsset(downloadUrl, assetName, onProgress) {
  try {
    return await downloadAssetInternal(downloadUrl, assetName, onProgress, 0, 4);
  } catch (err) {
    if (/cancelled/i.test(err.message || '')) throw err;
    return downloadAssetInternal(downloadUrl, assetName, onProgress, 0, 0);
  }
}

function cancelUpdateDownload() {
  if (activeDownloadRequest) {
    try {
      activeDownloadRequest.destroy(new Error('Download cancelled by user.'));
    } catch (_) {}
    activeDownloadRequest = null;
    return true;
  }
  return false;
}

function applyDownloadedUpdate(targetPath) {
  const exePath = targetPath || lastDownloadedFilePath;
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Downloaded update file was not found.');
  }

  const child = spawn(exePath, [], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  setTimeout(() => {
    app.quit();
  }, 350);

  return { launched: true, filePath: exePath };
}

module.exports = {
  evaluateUpdate,
  parseBuildMarker,
  RELEASES_PAGE_URL,
  checkForUpdates,
  downloadUpdateAsset,
  cancelUpdateDownload,
  applyDownloadedUpdate,
  getLastUpdateMeta: () => lastUpdateMeta,
};
