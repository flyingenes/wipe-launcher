const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');
const electron = require('electron');
const { getDataDir } = require('./config');

const app = electron && typeof electron === 'object' ? electron.app : null;
const shell = electron && typeof electron === 'object' ? electron.shell : null;
const electronNet = electron && typeof electron === 'object' ? electron.net : null;

const GITHUB_OWNER = 'flyingenes';
const GITHUB_REPO = 'wipe-launcher';
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_ATOM_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases.atom`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

let activeDownloadAbort = null;
let downloadCancelled = false;
let lastDownloadedFilePath = null;
let lastUpdateMeta = null;

function getAppVersionSafe() {
  try {
    const pkgVer = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')
    ).version;
    if (pkgVer) return pkgVer;
  } catch (_) {}
  try {
    if (app && typeof app.getVersion === 'function') return app.getVersion();
  } catch (_) {}
  return '0.0.0';
}

function isPackagedSafe() {
  try {
    return Boolean(app && app.isPackaged);
  } catch (_) {
    return false;
  }
}

function userAgent() {
  return `WIPE-Launcher/${getAppVersionSafe()} (Windows-x64)`;
}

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

function evaluateUpdate({ currentVersion, localBuildTime, remoteTag, remoteBody, isPackaged = false }) {
  const latestVersion = formatVersionLabel(remoteTag);
  const cmp = compareVersions(latestVersion, currentVersion);
  const remoteBuildTime = parseBuildMarker(remoteBody);
  if (cmp > 0) return { hasUpdate: true, reason: 'version', latestVersion, remoteBuildTime };
  if (cmp === 0 && remoteBuildTime > 0) {
    if (localBuildTime && remoteBuildTime - localBuildTime > 1000) {
      return { hasUpdate: true, reason: 'build', latestVersion, remoteBuildTime };
    }
    if (isPackaged && !localBuildTime) {
      return { hasUpdate: true, reason: 'build', latestVersion, remoteBuildTime };
    }
  }
  return { hasUpdate: false, reason: '', latestVersion, remoteBuildTime };
}

// ---------------------------------------------------------------------------
// ETag cache (prevents GitHub REST API 60/hr unauthenticated rate-limit hits;
// 304 Not Modified responses do not count against GitHub's rate limit).
// ---------------------------------------------------------------------------
function getCacheFilePath() {
  try {
    return path.join(getDataDir(), 'updater-cache.json');
  } catch (_) {
    return path.join(os.tmpdir(), 'wipe-updater-cache.json');
  }
}

function readReleaseCache() {
  try {
    const p = getCacheFilePath();
    if (!fs.existsSync(p)) return null;
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (parsed && parsed.release && parsed.release.tag_name) return parsed;
  } catch (_) {}
  return null;
}

function writeReleaseCache(etag, release) {
  try {
    if (!release || !release.tag_name) return;
    fs.writeFileSync(
      getCacheFilePath(),
      JSON.stringify({ etag: etag || '', fetchedAt: Date.now(), release }, null, 2),
      'utf8'
    );
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Resilient HTTP fetchers (IPv4-first Node HTTPS + Electron Chromium net)
// ---------------------------------------------------------------------------
function fetchViaNodeHttp(url, headers = {}, timeoutMs = 10000, redirects = 0, family = 4) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) {
      return reject(new Error('Too many redirects while checking updates.'));
    }

    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      fn(val);
    };

    const client = url.startsWith('https') ? https : http;
    const req = client.get(
      url,
      {
        family: family || undefined,
        headers: {
          'User-Agent': userAgent(),
          ...headers,
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          settled = true;
          const nextUrl = new URL(res.headers.location, url).toString();
          return fetchViaNodeHttp(nextUrl, headers, timeoutMs, redirects + 1, family).then(resolve, reject);
        }

        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('error', (err) => finish(reject, err));
        res.on('end', () => {
          finish(resolve, {
            statusCode: res.statusCode || 0,
            headers: res.headers || {},
            body,
          });
        });
      }
    );

    req.on('error', (err) => {
      if (settled) return;
      if (family === 4) {
        settled = true;
        return fetchViaNodeHttp(url, headers, timeoutMs, redirects, 0).then(resolve, reject);
      }
      finish(reject, err);
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Update check timed out.'));
    });
  });
}

function fetchViaElectronNet(url, headers = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!electronNet || !app || typeof app.isReady !== 'function' || !app.isReady()) {
      return reject(new Error('Electron net unavailable'));
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        req.abort();
      } catch (_) {}
      reject(new Error('Update check timed out.'));
    }, timeoutMs);

    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };

    let req;
    try {
      req = electronNet.request({ url, method: 'GET', redirect: 'follow' });
      req.setHeader('User-Agent', userAgent());
      for (const [k, v] of Object.entries(headers)) {
        if (v !== undefined && v !== null && v !== '') req.setHeader(k, v);
      }
      req.on('response', (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk.toString('utf8');
        });
        res.on('error', (err) => finish(reject, err));
        res.on('end', () => {
          const normHeaders = {};
          for (const [hk, hv] of Object.entries(res.headers || {})) {
            normHeaders[hk.toLowerCase()] = Array.isArray(hv) ? hv[0] : hv;
          }
          finish(resolve, {
            statusCode: res.statusCode || 0,
            headers: normHeaders,
            body,
          });
        });
      });
      req.on('error', (err) => finish(reject, err));
      req.end();
    } catch (err) {
      finish(reject, err);
    }
  });
}

async function fetchTextResilient(url, headers = {}, timeoutMs = 10000) {
  try {
    return await fetchViaNodeHttp(url, headers, timeoutMs, 0, 4);
  } catch (primaryErr) {
    try {
      return await fetchViaElectronNet(url, headers, timeoutMs);
    } catch (_) {
      throw primaryErr;
    }
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function htmlContentToMarkdownNotes(encodedHtml) {
  const html = decodeHtmlEntities(encodedHtml);
  return html
    .replace(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi, '\n## $1\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

function buildDeterministicAssetsForTag(tagName) {
  const cleanVer = formatVersionLabel(tagName);
  const setupName = `WIPE.V${cleanVer}.Setup.exe`;
  const portableName = `WIPE.V${cleanVer}.exe`;
  const base = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${encodeURIComponent(tagName)}`;
  return [
    {
      name: setupName,
      size: 0,
      browser_download_url: `${base}/${setupName}`,
    },
    {
      name: portableName,
      size: 0,
      browser_download_url: `${base}/${portableName}`,
    },
  ];
}

/**
 * Fallback release discovery via GitHub's public Atom feed (never subject to
 * the 60 req/hour unauthenticated REST API rate limit on CGNAT IPs).
 */
async function fetchLatestReleaseViaAtom() {
  const res = await fetchTextResilient(
    RELEASES_ATOM_URL,
    { Accept: 'application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8' },
    10000
  );
  if (res.statusCode !== 200 || !res.body) {
    throw new Error(`Atom feed responded with HTTP ${res.statusCode}`);
  }
  const entryMatch = res.body.match(/<entry>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];

  const linkMatch = entry.match(/href="https:\/\/github\.com\/[^"]+\/releases\/tag\/([^"&?]+)"/i);
  const idMatch = entry.match(/<id>[^<]*\/([^/<]+)<\/id>/i);
  const tagName = decodeURIComponent((linkMatch && linkMatch[1]) || (idMatch && idMatch[1]) || '').trim();
  if (!tagName) return null;

  const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const updatedMatch = entry.match(/<updated>([\s\S]*?)<\/updated>/i);
  const contentMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/i);

  const releaseName = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : `WIPE ${tagName.toUpperCase()}`;
  const publishedAt = updatedMatch ? updatedMatch[1].trim() : null;
  const body = contentMatch ? htmlContentToMarkdownNotes(contentMatch[1]) : '';

  return {
    tag_name: tagName,
    name: releaseName,
    published_at: publishedAt,
    html_url: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tagName)}`,
    body,
    assets: buildDeterministicAssetsForTag(tagName),
  };
}

async function fetchLatestReleaseMetadata({ force = false } = {}) {
  const cached = readReleaseCache();
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (cached && cached.etag) {
    headers['If-None-Match'] = cached.etag;
  }

  try {
    const res = await fetchTextResilient(RELEASES_API_URL, headers, 9000);
    if (res.statusCode === 304 && cached && cached.release) {
      return cached.release;
    }
    if (res.statusCode === 404) {
      return null;
    }
    if (res.statusCode >= 200 && res.statusCode < 300 && res.body) {
      const parsed = JSON.parse(res.body);
      writeReleaseCache(res.headers.etag || '', parsed);
      return parsed;
    }
    throw new Error(`GitHub API responded with HTTP ${res.statusCode}`);
  } catch (apiErr) {
    console.warn('[WIPE/UPDATE] Primary API check failed, trying Atom feed fallback:', apiErr.message);
    try {
      const atomRelease = await fetchLatestReleaseViaAtom();
      if (atomRelease) return atomRelease;
    } catch (atomErr) {
      console.warn('[WIPE/UPDATE] Atom fallback failed:', atomErr.message);
    }
    if (!force && cached && cached.release && Date.now() - (cached.fetchedAt || 0) < 6 * 3600 * 1000) {
      return cached.release;
    }
    throw apiErr;
  }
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

async function checkForUpdates(opts = {}) {
  const currentVersion = getAppVersionSafe();
  const portable = isPortableRuntime();

  const release = await fetchLatestReleaseMetadata(opts || {});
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
    isPackaged: isPackagedSafe(),
  });
  const { hasUpdate, latestVersion } = verdict;
  const fallbackAssets = buildDeterministicAssetsForTag(remoteTag);
  const asset =
    pickReleaseAsset(release.assets, portable) || pickReleaseAsset(fallbackAssets, portable);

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

// ---------------------------------------------------------------------------
// Download staging & integrity verification
// ---------------------------------------------------------------------------
function getUpdateStagingDir() {
  const dir = path.join(os.tmpdir(), 'wipe-launcher-updates');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function pruneOldStagingFiles(keepBaseName) {
  try {
    const dir = getUpdateStagingDir();
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    for (const entry of fs.readdirSync(dir)) {
      if (entry === keepBaseName || entry === `${keepBaseName}.part` || entry.endsWith('.ps1')) continue;
      const full = path.join(dir, entry);
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoff) fs.unlinkSync(full);
      } catch (_) {}
    }
  } catch (_) {}
}

function hasValidPeHeader(filePath) {
  let fd = null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 1024 * 1024) return false;
    fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(2);
    const bytesRead = fs.readSync(fd, hdr, 0, 2, 0);
    return bytesRead === 2 && hdr[0] === 0x4d && hdr[1] === 0x5a; // 'MZ'
  } catch (_) {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (_) {}
    }
  }
}

function resolveDownloadDestination(assetName, expectedSize = 0) {
  const safeName = path.basename(assetName || 'WIPE-Update-Setup.exe').replace(/[<>:"/\\|?*]+/g, '_');
  const dir = getUpdateStagingDir();
  pruneOldStagingFiles(safeName);

  const primary = path.join(dir, safeName);
  if (fs.existsSync(primary)) {
    // Reuse already-downloaded verified binary of identical byte length
    try {
      const st = fs.statSync(primary);
      if (expectedSize > 0 && st.size === expectedSize && hasValidPeHeader(primary)) {
        return { destPath: primary, alreadyComplete: true, size: st.size };
      }
      // Test whether primary is unlocked and replaceable
      fs.unlinkSync(primary);
      return { destPath: primary, alreadyComplete: false, size: 0 };
    } catch (_) {
      const ext = path.extname(safeName) || '.exe';
      const base = path.basename(safeName, ext);
      return {
        destPath: path.join(dir, `${base}-${Date.now()}${ext}`),
        alreadyComplete: false,
        size: 0,
      };
    }
  }
  return { destPath: primary, alreadyComplete: false, size: 0 };
}

function streamDownloadAttempt({
  url,
  tmpPath,
  expectedTotalBytes,
  onProgress,
  redirects = 0,
  family = 4,
}) {
  return new Promise((resolve, reject) => {
    if (downloadCancelled) return reject(new Error('Download cancelled by user.'));
    if (redirects > 8) return reject(new Error('Too many redirects while downloading update.'));

    let resumeOffset = 0;
    if (redirects === 0 && fs.existsSync(tmpPath)) {
      try {
        resumeOffset = fs.statSync(tmpPath).size || 0;
        if (expectedTotalBytes > 0 && resumeOffset >= expectedTotalBytes) {
          fs.unlinkSync(tmpPath);
          resumeOffset = 0;
        }
      } catch (_) {
        resumeOffset = 0;
      }
    }

    const headers = { 'User-Agent': userAgent() };
    if (resumeOffset > 0) {
      headers.Range = `bytes=${resumeOffset}-`;
    }

    const client = url.startsWith('https') ? https : http;
    let settled = false;
    let fileStream = null;
    let stallTimer = null;

    const clearStall = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const armStall = (req) => {
      clearStall();
      stallTimer = setTimeout(() => {
        req.destroy(new Error('Update download stalled (connection timed out).'));
      }, 30000);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearStall();
      activeDownloadAbort = null;
      if (fileStream) {
        try {
          fileStream.destroy();
        } catch (_) {}
      }
      reject(err);
    };

    const req = client.get(
      url,
      { family: family || undefined, headers },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          settled = true;
          clearStall();
          const nextUrl = new URL(res.headers.location, url).toString();
          return streamDownloadAttempt({
            url: nextUrl,
            tmpPath,
            expectedTotalBytes,
            onProgress,
            redirects: redirects + 1,
            family,
          }).then(resolve, reject);
        }

        const isPartial = res.statusCode === 206 && resumeOffset > 0;
        if (res.statusCode !== 200 && !isPartial) {
          res.resume();
          // If Range was rejected with 416, wipe partial file so retry starts fresh
          if (res.statusCode === 416) {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch (_) {}
          }
          return fail(new Error(`Update download failed (HTTP ${res.statusCode}).`));
        }

        const contentLen = parseInt(res.headers['content-length'] || '0', 10);
        const startBytes = isPartial ? resumeOffset : 0;
        const totalBytes =
          contentLen > 0 ? startBytes + contentLen : expectedTotalBytes || 0;

        let transferredBytes = startBytes;
        let sessionBytes = 0;
        const startedAt = Date.now();
        let lastEmit = 0;

        fileStream = fs.createWriteStream(tmpPath, { flags: isPartial ? 'a' : 'w' });
        armStall(req);

        res.on('data', (chunk) => {
          armStall(req);
          transferredBytes += chunk.length;
          sessionBytes += chunk.length;
          const now = Date.now();
          if (onProgress && (now - lastEmit >= 70 || (totalBytes > 0 && transferredBytes >= totalBytes))) {
            lastEmit = now;
            const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
            const speedBytesPerSec = sessionBytes / elapsedSec;
            const percent =
              totalBytes > 0 ? Math.min(100, Math.round((transferredBytes / totalBytes) * 100)) : 0;
            onProgress({
              percent,
              transferredBytes,
              totalBytes,
              speedBytesPerSec,
            });
          }
        });

        res.on('aborted', () => fail(new Error('Update download connection was interrupted.')));
        res.on('error', fail);
        fileStream.on('error', fail);

        fileStream.on('close', () => {
          if (settled) return;
          clearStall();
          if (downloadCancelled) {
            return fail(new Error('Download cancelled by user.'));
          }
          if (totalBytes > 0 && transferredBytes !== totalBytes) {
            return fail(
              new Error(`Update download incomplete (${transferredBytes} of ${totalBytes} bytes).`)
            );
          }
          settled = true;
          activeDownloadAbort = null;
          resolve({ transferredBytes, totalBytes: totalBytes || transferredBytes });
        });

        res.pipe(fileStream);
      }
    );

    armStall(req);
    activeDownloadAbort = () => {
      clearStall();
      try {
        req.destroy(new Error('Download cancelled by user.'));
      } catch (_) {}
      if (fileStream) {
        try {
          fileStream.destroy();
        } catch (_) {}
      }
    };

    req.on('error', fail);
  });
}

async function downloadUpdateAsset(downloadUrl, assetName, onProgress, expectedSize = 0) {
  if (!downloadUrl) throw new Error('No update asset URL available.');
  downloadCancelled = false;

  const knownSize = expectedSize || lastUpdateMeta?.asset?.size || 0;
  const resolved = resolveDownloadDestination(assetName, knownSize);
  const { destPath } = resolved;

  if (resolved.alreadyComplete) {
    lastDownloadedFilePath = destPath;
    if (onProgress) {
      onProgress({
        percent: 100,
        transferredBytes: resolved.size,
        totalBytes: resolved.size,
        speedBytesPerSec: 0,
      });
    }
    return { filePath: destPath, cached: true };
  }

  const tmpPath = `${destPath}.part`;
  const attempts = [
    { family: 4, delayMs: 0 },
    { family: 4, delayMs: 900 },
    { family: 0, delayMs: 1400 },
  ];

  let lastErr = null;
  for (let i = 0; i < attempts.length; i++) {
    if (downloadCancelled) break;
    if (attempts[i].delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempts[i].delayMs));
    }
    if (downloadCancelled) break;

    try {
      const stats = await streamDownloadAttempt({
        url: downloadUrl,
        tmpPath,
        expectedTotalBytes: knownSize,
        onProgress,
        redirects: 0,
        family: attempts[i].family,
      });

      if (!hasValidPeHeader(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch (_) {}
        throw new Error('Downloaded file is not a valid Windows executable.');
      }

      if (fs.existsSync(destPath)) {
        fs.unlinkSync(destPath);
      }
      fs.renameSync(tmpPath, destPath);
      lastDownloadedFilePath = destPath;

      if (onProgress) {
        onProgress({
          percent: 100,
          transferredBytes: stats.transferredBytes,
          totalBytes: stats.totalBytes,
          speedBytesPerSec: 0,
        });
      }
      return { filePath: destPath };
    } catch (err) {
      lastErr = err;
      if (downloadCancelled || /cancelled/i.test(err.message || '')) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (_) {}
        throw new Error('Download cancelled by user.');
      }
      console.warn(`[WIPE/UPDATE] Download attempt ${i + 1} failed:`, err.message);
    }
  }

  throw lastErr || new Error('Update download failed.');
}

function cancelUpdateDownload() {
  downloadCancelled = true;
  if (activeDownloadAbort) {
    const abortFn = activeDownloadAbort;
    activeDownloadAbort = null;
    abortFn();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Detached Trampoline Updater:
// Waits for the running launcher PID to exit completely (releasing all file
// locks and single-instance mutex), then either replaces the Portable .exe
// in-place and relaunches it, or runs the NSIS Setup upgrade seamlessly.
// ---------------------------------------------------------------------------
function buildPowerShellTrampolineScript() {
  return (
    '\uFEFF' +
    [
      "$ErrorActionPreference = 'SilentlyContinue'",
      '$waitPid = [int]$env:WIPE_UPD_PID',
      '$src = $env:WIPE_UPD_SRC',
      '$dst = $env:WIPE_UPD_DST',
      '$relaunch = $env:WIPE_UPD_RELAUNCH',
      '$mode = $env:WIPE_UPD_MODE',
      '',
      'if ($waitPid -gt 0) {',
      '  try { Wait-Process -Id $waitPid -Timeout 15 -ErrorAction SilentlyContinue } catch {}',
      '}',
      'Start-Sleep -Milliseconds 450',
      '',
      "if ($mode -eq 'portable' -and $dst) {",
      '  $copied = $false',
      '  for ($i = 0; $i -lt 50; $i++) {',
      '    try {',
      '      Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop',
      '      $copied = $true',
      '      break',
      '    } catch {',
      '      Start-Sleep -Milliseconds 500',
      '    }',
      '  }',
      '  if ($copied) {',
      '    $wd = Split-Path -Parent $dst',
      '    Start-Process -FilePath $dst -WorkingDirectory $wd',
      '    try { Remove-Item -LiteralPath $src -Force -ErrorAction SilentlyContinue } catch {}',
      '  } else {',
      '    Start-Process -FilePath $src',
      '  }',
      "} elseif ($mode -eq 'nsis-silent') {",
      '  $ok = $false',
      '  try {',
      "    $p = Start-Process -FilePath $src -ArgumentList '/S' -Wait -PassThru -ErrorAction Stop",
      '    if ($p -and $p.ExitCode -eq 0) {',
      '      Start-Sleep -Milliseconds 350',
      '      $target = $relaunch',
      '      if (-not ($target -and (Test-Path -LiteralPath $target))) {',
      '        $alt = Join-Path $env:LOCALAPPDATA "Programs\\wipe-launcher\\WIPE Launcher.exe"',
      '        if (Test-Path -LiteralPath $alt) { $target = $alt }',
      '      }',
      '      if ($target -and (Test-Path -LiteralPath $target)) {',
      '        Start-Process -FilePath $target -WorkingDirectory (Split-Path -Parent $target)',
      '        $ok = $true',
      '      }',
      '    }',
      '  } catch {}',
      '  if (-not $ok) {',
      '    Start-Process -FilePath $src',
      '  }',
      '} else {',
      '  Start-Process -FilePath $src',
      '}',
      '',
    ].join('\r\n')
  );
}

function applyDownloadedUpdate(targetPath) {
  const exePath = targetPath || lastDownloadedFilePath;
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Downloaded update file was not found.');
  }
  if (!hasValidPeHeader(exePath)) {
    throw new Error('Downloaded update package is corrupted or incomplete.');
  }

  const portable = isPortableRuntime();
  const portableTarget = process.env.PORTABLE_EXECUTABLE_FILE || '';
  const packaged = isPackagedSafe();
  const mode = portable ? 'portable' : packaged ? 'nsis-silent' : 'nsis-interactive';

  const scriptPath = path.join(getUpdateStagingDir(), 'wipe-apply-update.ps1');
  fs.writeFileSync(scriptPath, buildPowerShellTrampolineScript(), 'utf8');

  const psExe = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
  const runner = fs.existsSync(psExe) ? psExe : 'powershell.exe';

  const quitForUpdate = () => {
    try {
      if (app && typeof app.releaseSingleInstanceLock === 'function') {
        app.releaseSingleInstanceLock();
      }
    } catch (_) {}
    setTimeout(() => {
      if (app && typeof app.exit === 'function') app.exit(0);
    }, 180);
  };

  try {
    const child = spawn(
      runner,
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: {
          ...process.env,
          WIPE_UPD_PID: String(process.pid),
          WIPE_UPD_SRC: exePath,
          WIPE_UPD_DST: portableTarget,
          WIPE_UPD_RELAUNCH: packaged ? process.execPath : '',
          WIPE_UPD_MODE: mode,
        },
      }
    );

    child.on('error', (err) => {
      console.error('[WIPE/UPDATE] PowerShell helper failed, opening update directly:', err);
      if (shell && typeof shell.openPath === 'function') {
        shell.openPath(exePath).finally(quitForUpdate);
      }
    });

    child.unref();
    quitForUpdate();
    return { launched: true, filePath: exePath, mode };
  } catch (err) {
    if (shell && typeof shell.openPath === 'function') {
      shell.openPath(exePath);
      quitForUpdate();
      return { launched: true, filePath: exePath, mode: 'shell-fallback' };
    }
    throw err;
  }
}

module.exports = {
  evaluateUpdate,
  parseBuildMarker,
  fetchLatestReleaseViaAtom,
  hasValidPeHeader,
  RELEASES_PAGE_URL,
  checkForUpdates,
  downloadUpdateAsset,
  cancelUpdateDownload,
  applyDownloadedUpdate,
  getLastUpdateMeta: () => lastUpdateMeta,
};
