const fs = require('fs');
const path = require('path');
const https = require('https');
const AdmZip = require('adm-zip');
const { getDataDir } = require('./config');
const { findSystemJavaInstallations } = require('./java');

const RUNTIMES_DIR = path.join(getDataDir(), 'runtimes');

function getRuntimesDir() {
  if (!fs.existsSync(RUNTIMES_DIR)) {
    fs.mkdirSync(RUNTIMES_DIR, { recursive: true });
  }
  return RUNTIMES_DIR;
}

/**
 * Determines required major Java version for a given Minecraft version string.
 * MC 26+ requires Java 25 (class file 69.0)
 * MC 1.21+ requires Java 21
 * MC 1.17-1.20 requires Java 17
 * MC 1.8-1.16 requires Java 8
 */
function getRequiredJavaVersion(mcVersion) {
  if (!mcVersion) return 21;
  const parts = mcVersion.split('.').map(p => parseInt(p, 10));
  const major = parts[0] || 1;
  const minor = parts[1] || 0;
  const patch = parts[2] || 0;

  // MC 26.x and above (Java Edition 2.0+) require Java 25
  if (major >= 26) return 25;
  if (major > 1) return 25;

  // 1.21 and above require Java 21
  if (minor >= 21) return 21;
  // 1.20.5+ also requires Java 21
  if (minor === 20 && patch >= 5) return 21;
  // 1.17 through 1.20.4 require Java 17
  if (minor >= 17) return 17;
  // 1.16.5 and below require Java 8
  return 8;
}

/**
 * Downloads a binary with redirect support and progress reporting.
 */
function downloadFileWithRedirect(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    const dir = path.dirname(destPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const file = fs.createWriteStream(destPath);
    let resolved = false;

    function cleanup(err) {
      if (resolved) return;
      resolved = true;
      file.close(() => {
        try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (e) {}
        if (err) reject(err);
        else resolve();
      });
    }

    function makeRequest(currentUrl, redirectCount) {
      if (redirectCount > 10) {
        cleanup(new Error('Too many redirects'));
        return;
      }

      https.get(currentUrl, {
        headers: { 'User-Agent': 'WIPE-Launcher/1.6.0 (contact@wipelauncher.local)' },
        timeout: 60000,
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          makeRequest(res.headers.location, redirectCount + 1);
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          cleanup(new Error(`Failed to download: HTTP ${res.statusCode} from ${currentUrl}`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let downloadedBytes = 0;

        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          file.write(chunk);
          if (onProgress && totalBytes > 0) {
            const percent = Math.round((downloadedBytes / totalBytes) * 100);
            onProgress({ downloaded: downloadedBytes, total: totalBytes, percent });
          }
        });

        res.on('end', () => {
          if (!resolved) {
            resolved = true;
            file.end(() => resolve());
          }
        });

        res.on('error', (err) => cleanup(err));
      }).on('error', (err) => cleanup(err))
        .on('timeout', () => cleanup(new Error('Connection timed out')));
    }

    makeRequest(url, 0);
  });
}

/**
 * Builds Adoptium download URL. Tries GA first, then EA for versions not yet GA.
 */
function getAdoptiumUrl(majorVersion, channel = 'ga') {
  return `https://api.adoptium.net/v3/binary/latest/${majorVersion}/${channel}/windows/x64/jre/hotspot/normal/eclipse`;
}

/**
 * Extracts a zip archive to a directory safely.
 */
function extractZip(zipPath, destDir) {
  try {
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(destDir, true);
    return true;
  } catch (e) {
    console.error('[WIPE/JAVA] Failed to extract zip:', e.message);
    return false;
  }
}

/**
 * Downloads and installs a Java runtime of the given major version.
 * Tries GA release first, then falls back to EA (for upcoming versions like 25).
 */
async function downloadJavaRuntime(requiredMajor, onProgress) {
  const localJreDir = path.join(getRuntimesDir(), `jre-${requiredMajor}`);

  // Clean up incomplete previous attempts
  if (fs.existsSync(localJreDir)) {
    const existing = findJavaInDir(localJreDir);
    if (existing) {
      console.log(`[WIPE/JAVA] Already have Java ${requiredMajor} at:`, existing);
      return existing;
    }
    // Incomplete extraction - clean up
    try { fs.rmSync(localJreDir, { recursive: true, force: true }); } catch (e) {}
  }

  const zipPath = path.join(getRuntimesDir(), `temp-jre-${requiredMajor}-${Date.now()}.zip`);

  // Try GA first, then EA for newer/upcoming versions
  const urlsToTry = [
    getAdoptiumUrl(requiredMajor, 'ga'),
    getAdoptiumUrl(requiredMajor, 'ea'),
  ];

  let downloaded = false;
  for (const url of urlsToTry) {
    try {
      if (onProgress) onProgress({ status: `Downloading Java ${requiredMajor} runtime (one-time setup)...` });
      console.log(`[WIPE/JAVA] Trying download from: ${url}`);

      await downloadFileWithRedirect(url, zipPath, (prog) => {
        if (onProgress) onProgress({ status: `Downloading Java ${requiredMajor} (${prog.percent}%)...` });
      });

      // Verify zip is valid
      const stats = fs.existsSync(zipPath) && fs.statSync(zipPath);
      if (stats && stats.size > 100000) {
        downloaded = true;
        break;
      }
    } catch (e) {
      console.warn(`[WIPE/JAVA] Download failed from ${url}:`, e.message);
      try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (e2) {}
    }
  }

  if (!downloaded) {
    throw new Error(`Failed to download Java ${requiredMajor} from Adoptium. Check your internet connection.`);
  }

  if (onProgress) onProgress({ status: `Extracting Java ${requiredMajor}...` });

  if (!fs.existsSync(localJreDir)) fs.mkdirSync(localJreDir, { recursive: true });
  const ok = extractZip(zipPath, localJreDir);

  // Clean up zip
  try { fs.unlinkSync(zipPath); } catch (e) {}

  if (!ok) {
    try { fs.rmSync(localJreDir, { recursive: true, force: true }); } catch (e) {}
    throw new Error(`Java ${requiredMajor} extraction failed.`);
  }

  const foundJava = findJavaInDir(localJreDir);
  if (!foundJava) {
    try { fs.rmSync(localJreDir, { recursive: true, force: true }); } catch (e) {}
    throw new Error(`Java extraction incomplete: javaw.exe not found in ${localJreDir}`);
  }

  console.log(`[WIPE/JAVA] Successfully installed Java ${requiredMajor}:`, foundJava);
  return foundJava;
}

/**
 * Finds the best compatible Java from system installations.
 * Prefers exact match, but accepts higher compatible versions.
 * Java backward compatibility: higher Java can run lower-version class files.
 */
function findCompatibleSystemJava(systemInstalls, requiredMajor) {
  // 1. Exact match
  const exact = systemInstalls.find(j => j.majorVersion === requiredMajor);
  if (exact && fs.existsSync(exact.path)) {
    console.log(`[WIPE/JAVA] Exact system Java ${requiredMajor} found:`, exact.path);
    return exact.path;
  }

  // 2. Compatible higher version
  // Java is backward compatible for class files:
  // Java 25 can run Java 21 / 17 / 8 class files
  // Java 21 can run Java 17 / 8 class files
  // Java 17 can run Java 8 class files
  // But Java 8 CANNOT run Java 17+ class files
  const compatibleVersions = systemInstalls
    .filter(j => j.majorVersion > requiredMajor)
    .sort((a, b) => a.majorVersion - b.majorVersion); // prefer closest higher version

  for (const j of compatibleVersions) {
    if (fs.existsSync(j.path)) {
      console.log(`[WIPE/JAVA] Using compatible higher Java ${j.majorVersion} (required ${requiredMajor}):`, j.path);
      return j.path;
    }
  }

  return null;
}

/**
 * Resolves the appropriate Java executable for a given Minecraft version.
 * Priority:
 * 1. Custom Java path from settings
 * 2. Exact system Java match
 * 3. Compatible higher system Java
 * 4. Pre-downloaded local runtime
 * 5. Auto-download from Adoptium
 */
async function resolveJavaRuntime(mcVersion, onProgress, customJavaPath) {
  // 1. User-specified custom Java path
  if (customJavaPath && customJavaPath.trim()) {
    if (fs.existsSync(customJavaPath)) {
      console.log(`[WIPE/JAVA] Using custom Java path:`, customJavaPath);
      return customJavaPath;
    } else {
      console.warn(`[WIPE/JAVA] Custom Java path not found: ${customJavaPath}, falling back to auto-detection.`);
    }
  }

  const requiredMajor = getRequiredJavaVersion(mcVersion);
  console.log(`[WIPE/JAVA] MC ${mcVersion} requires Java ${requiredMajor}`);

  // 2 & 3. Check system installations (exact + compatible higher)
  const systemInstalls = findSystemJavaInstallations();
  const systemJava = findCompatibleSystemJava(systemInstalls, requiredMajor);
  if (systemJava) return systemJava;

  // 4. Check pre-downloaded local runtime
  const localJreDir = path.join(getRuntimesDir(), `jre-${requiredMajor}`);
  if (fs.existsSync(localJreDir)) {
    const found = findJavaInDir(localJreDir);
    if (found) {
      console.log(`[WIPE/JAVA] Found local downloaded Java ${requiredMajor}:`, found);
      return found;
    }
  }

  // 5. Auto-download from Adoptium
  console.log(`[WIPE/JAVA] No Java ${requiredMajor} found, downloading...`);
  return await downloadJavaRuntime(requiredMajor, onProgress);
}

/**
 * Recursively searches a directory for javaw.exe or java.exe.
 * Prefers javaw.exe (no console window on Windows).
 */
function findJavaInDir(startDir) {
  if (!fs.existsSync(startDir)) return null;

  let javaFallback = null;

  function search(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = search(full);
        if (sub && sub.toLowerCase().includes('javaw')) return sub;
        if (sub && !javaFallback) javaFallback = sub;
      } else {
        const name = entry.name.toLowerCase();
        if (name === 'javaw.exe') return full;
        if (name === 'java.exe' && !javaFallback) javaFallback = full;
      }
    }
    return null;
  }

  return search(startDir) || javaFallback;
}

module.exports = {
  getRequiredJavaVersion,
  resolveJavaRuntime,
  getRuntimesDir,
};
