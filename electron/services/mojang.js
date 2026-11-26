const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { getVersionsDir, getDataDir } = require('./config');
const { downloadFile } = require('./downloader');

const MOJANG_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'WIPE-Launcher/1.1.0 (contact@wipelauncher.local)',
      }
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchJson(res.headers.location).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode} when fetching ${url}`));
      }
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

/**
 * Fetches the official Mojang version manifest (v2)
 */
async function getVersionManifest(forceRefresh = false) {
  const versionsDir = getVersionsDir();
  const manifestFile = path.join(versionsDir, 'version_manifest_v2.json');

  if (!forceRefresh && fs.existsSync(manifestFile)) {
    try {
      const stats = fs.statSync(manifestFile);
      const isRecent = (Date.now() - stats.mtimeMs) < 1000 * 60 * 60 * 24; // 24 hours
      if (isRecent) {
        return JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      }
    } catch (e) {
      console.warn('[WIPE/MOJANG] Error reading cached manifest, fetching fresh...', e);
    }
  }

  const data = await fetchJson(MOJANG_MANIFEST_URL);
  try {
    fs.writeFileSync(manifestFile, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {}

  return data;
}

/**
 * Fetches the specific version package details (client jar URL, assetIndex, libraries, natives)
 */
async function getVersionDetails(versionId) {
  const versionsDir = getVersionsDir();
  const versionFile = path.join(versionsDir, versionId, `${versionId}.json`);

  if (fs.existsSync(versionFile)) {
    try {
      return JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    } catch (e) {}
  }

  const manifest = await getVersionManifest();
  const found = manifest.versions.find(v => v.id === versionId);
  if (!found) {
    throw new Error(`Minecraft version ${versionId} not found in Mojang manifest.`);
  }

  const details = await fetchJson(found.url);
  const dir = path.dirname(versionFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(versionFile, JSON.stringify(details, null, 2), 'utf8');

  return details;
}

/**
 * Fetches Fabric loader version metadata if applicable
 */
async function getFabricVersionDetails(gameVersion, loaderVersion = null) {
  try {
    let url = `https://meta.fabricmc.net/v2/versions/loader/${gameVersion}`;
    if (loaderVersion) url += `/${loaderVersion}`;
    const loaders = await fetchJson(url);
    if (!loaders || loaders.length === 0) {
      throw new Error(`No Fabric loader versions found for Minecraft ${gameVersion}. This version may not be supported by Fabric.`);
    }
    const selected = loaderVersion 
      ? loaders.find(l => l.loader.version === loaderVersion) || loaders[0]
      : loaders[0];
    if (!selected || !selected.loader) {
      throw new Error(`No Fabric loader found for Minecraft ${gameVersion}`);
    }
    const profileUrl = `https://meta.fabricmc.net/v2/versions/loader/${gameVersion}/${selected.loader.version}/profile/json`;
    return await fetchJson(profileUrl);
  } catch (e) {
    console.error('[WIPE/FABRIC] Error fetching Fabric profile:', e);
    throw e;
  }
}

/**
 * Fetches Quilt loader version metadata if applicable
 */
async function getQuiltVersionDetails(gameVersion, loaderVersion = null) {
  try {
    let url = `https://meta.quiltmc.org/v3/versions/loader/${gameVersion}`;
    if (loaderVersion) url += `/${loaderVersion}`;
    const loaders = await fetchJson(url);
    const selected = Array.isArray(loaders) ? loaders[0] : loaders;
    if (!selected || !selected.loader) {
      throw new Error(`No Quilt loader found for Minecraft ${gameVersion}`);
    }
    const profileUrl = `https://meta.quiltmc.org/v3/versions/loader/${gameVersion}/${selected.loader.version}/profile/json`;
    return await fetchJson(profileUrl);
  } catch (e) {
    console.error('[WIPE/QUILT] Error fetching Quilt profile:', e);
    throw e;
  }
}

/**
 * Executes the Forge installer in headless client mode to produce the patched client and libraries.
 */
function installForgeClient(installerPath, javaExe, onProgress) {
  return new Promise((resolve, reject) => {
    const dataDir = getDataDir();
    const profileJsonPath = path.join(dataDir, 'launcher_profiles.json');
    if (!fs.existsSync(profileJsonPath)) {
      fs.writeFileSync(profileJsonPath, JSON.stringify({ profiles: {} }, null, 2), 'utf8');
    }

    if (onProgress) onProgress({ status: 'Installing Minecraft Forge client...' });

    const child = spawn(javaExe, ['-jar', installerPath, '--installClient', dataDir], {
      cwd: dataDir,
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Forge installer failed with exit code ${code}`));
      }
    });
  });
}

/**
 * Fetches Forge version metadata and executes installer profile if not already installed
 */
async function getForgeVersionDetails(gameVersion, loaderVersion = null, javaExe = 'java', onProgress = null) {
  const cacheDir = path.join(getDataDir(), 'cache', 'forge');
  const versionsDir = getVersionsDir();
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });

  let forgeVer = loaderVersion;
  if (!forgeVer) {
    try {
      const forgeList = await fetchJson(`https://bmclapi2.bangbang93.com/forge/minecraft/${gameVersion}`);
      if (Array.isArray(forgeList) && forgeList.length > 0) {
        const sorted = [...forgeList].sort((a, b) => (b.build || 0) - (a.build || 0));
        forgeVer = sorted[0].version || sorted[0].build;
      }
    } catch (e) {
      console.warn('[WIPE/FORGE] BMCLAPI lookup failed:', e.message);
    }
  }

  if (!forgeVer) {
    throw new Error(`Could not find a compatible Forge version for Minecraft ${gameVersion}`);
  }

  const installedDir = path.join(versionsDir, `${gameVersion}-forge-${forgeVer}`);
  const installedJson = path.join(installedDir, `${gameVersion}-forge-${forgeVer}.json`);

  if (fs.existsSync(installedJson)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(installedJson, 'utf8'));
      return {
        ...parsed,
        forgeVersion: forgeVer,
        gameVersion,
      };
    } catch (e) {}
  }

  const installerName = `forge-${gameVersion}-${forgeVer}-installer.jar`;
  const installerPath = path.join(cacheDir, installerName);

  if (fs.existsSync(installerPath)) {
    const stats = fs.statSync(installerPath);
    if (stats.size < 1000) {
      // Corrupted/truncated installer, re-download
      fs.unlinkSync(installerPath);
    }
  }

  if (!fs.existsSync(installerPath)) {
    const downloadUrls = [
      `https://maven.minecraftforge.net/net/minecraftforge/forge/${gameVersion}-${forgeVer}/${installerName}`,
      `https://bmclapi2.bangbang93.com/forge/download?mcversion=${gameVersion}&version=${forgeVer}&category=installer&format=jar`
    ];

    let downloaded = false;
    for (const u of downloadUrls) {
      try {
        if (onProgress) onProgress({ status: `Downloading Forge installer (${forgeVer})...` });
        await downloadFile(u, installerPath);
        downloaded = true;
        break;
      } catch (err) {
        console.warn(`Forge mirror failed (${u}):`, err.message);
      }
    }
    if (!downloaded) {
      throw new Error(`Failed to download Forge installer for ${gameVersion}-${forgeVer}`);
    }
  }

  // Run headless Forge installer
  await installForgeClient(installerPath, javaExe, onProgress);

  if (fs.existsSync(installedJson)) {
    const parsed = JSON.parse(fs.readFileSync(installedJson, 'utf8'));
    return {
      ...parsed,
      forgeVersion: forgeVer,
      gameVersion,
    };
  }

  // Fallback to reading version.json from installer
  const zip = new AdmZip(installerPath);
  const versionEntry = zip.getEntry('version.json');
  if (!versionEntry) {
    throw new Error(`version.json missing from Forge installer: ${installerName}`);
  }

  const versionJson = JSON.parse(versionEntry.getData().toString('utf8'));
  return {
    ...versionJson,
    forgeVersion: forgeVer,
    gameVersion,
    installerPath,
  };
}

/**
 * Fetches NeoForge version metadata and installer profile
 */
async function getNeoForgeVersionDetails(gameVersion, loaderVersion = null) {
  const cacheDir = path.join(getDataDir(), 'cache', 'neoforge');
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });

  let neoVer = loaderVersion;
  if (!neoVer) {
    try {
      const neoList = await fetchJson(`https://bmclapi2.bangbang93.com/neoforge/list/${gameVersion}`);
      if (Array.isArray(neoList) && neoList.length > 0) {
        neoVer = neoList[neoList.length - 1].version;
      }
    } catch (e) {
      console.warn('[WIPE/NEOFORGE] BMCLAPI lookup failed:', e.message);
    }
  }

  if (!neoVer) {
    throw new Error(`Could not find a compatible NeoForge version for Minecraft ${gameVersion}`);
  }

  const installerName = `neoforge-${neoVer}-installer.jar`;
  const installerPath = path.join(cacheDir, installerName);

  if (fs.existsSync(installerPath)) {
    const stats = fs.statSync(installerPath);
    if (stats.size < 1000) {
      // Corrupted/truncated installer, re-download
      fs.unlinkSync(installerPath);
    }
  }

  if (!fs.existsSync(installerPath)) {
    const downloadUrls = [
      `https://maven.neoforged.net/releases/net/neoforged/neoforge/${neoVer}/${installerName}`,
      `https://bmclapi2.bangbang93.com/neoforge/version/${neoVer}/download/installer.jar`
    ];

    let downloaded = false;
    for (const u of downloadUrls) {
      try {
        await downloadFile(u, installerPath);
        downloaded = true;
        break;
      } catch (err) {
        console.warn(`NeoForge mirror failed (${u}):`, err.message);
      }
    }
    if (!downloaded) {
      throw new Error(`Failed to download NeoForge installer for ${neoVer}`);
    }
  }

  const zip = new AdmZip(installerPath);
  const versionEntry = zip.getEntry('version.json');
  if (!versionEntry) {
    throw new Error(`version.json missing from NeoForge installer: ${installerName}`);
  }

  const versionJson = JSON.parse(versionEntry.getData().toString('utf8'));
  return {
    ...versionJson,
    neoForgeVersion: neoVer,
    gameVersion,
    installerPath,
  };
}

module.exports = {
  getVersionManifest,
  getVersionDetails,
  getFabricVersionDetails,
  getQuiltVersionDetails,
  getForgeVersionDetails,
  getNeoForgeVersionDetails,
};
