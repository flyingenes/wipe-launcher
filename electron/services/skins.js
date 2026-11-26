const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { getDataDir } = require('./config');
const { loadAccounts, saveAccounts } = require('./auth');

const SKINS_DIR = path.join(getDataDir(), 'skins');
const PRESETS_FILE = path.join(SKINS_DIR, 'presets.json');

function ensureSkinsDir() {
  if (!fs.existsSync(SKINS_DIR)) {
    fs.mkdirSync(SKINS_DIR, { recursive: true });
  }
}

/**
 * Downloads a buffer from an HTTP or HTTPS URL with redirect support and clean socket cleanup.
 */
function fetchBuffer(url, timeoutMs = 15000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft < 0) {
      return reject(new Error('Too many redirects while fetching skin'));
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch (_) {
      return reject(new Error('Invalid skin URL'));
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + (parsed.search || ''),
      method: 'GET',
      headers: {
        'User-Agent': 'WIPE-Launcher/11.0.0',
        'Accept': '*/*',
      },
      timeout: timeoutMs,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        return fetchBuffer(nextUrl, timeoutMs, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode === 204 || res.statusCode === 404) {
        res.resume();
        return reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });

    req.on('error', (err) => reject(new Error(err.message || 'Network request failed')));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.end();
  });
}

/**
 * Checks if a PNG buffer is a valid Minecraft skin (supports 64x64, 64x32, and HD multiples up to 2048px).
 */
function inspectSkinBuffer(buf) {
  if (!buf || buf.length < 24) return { valid: false, error: 'Empty or incomplete skin file' };
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4E || buf[3] !== 0x47) {
    return { valid: false, error: 'Not a valid PNG image' };
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const validRatio = width >= 64 && width <= 2048 && width % 64 === 0 && (height === width || height === width / 2);
  if (validRatio) {
    return { valid: true, width, height, hd: width > 64 };
  }
  return {
    valid: false,
    width,
    height,
    error: `Invalid skin dimensions (${width}x${height}). Expected 64x64, 64x32, or HD 2:1 / 1:1 ratio (e.g. 128x128).`,
  };
}

function resolveBundledSkinPath(relPath) {
  if (!relPath) return null;
  if (path.isAbsolute(relPath) && fs.existsSync(relPath)) return relPath;
  const candidate = path.join(__dirname, '..', '..', 'src', relPath.replace(/^[/\\]+/, ''));
  if (fs.existsSync(candidate)) return candidate;
  return null;
}

/**
 * Built-in default presets.
 */
function loadPresets() {
  ensureSkinsDir();
  if (fs.existsSync(PRESETS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (_) {}
  }
  const defaults = [
    {
      id: 'preset-steve',
      title: 'Steve (Classic)',
      model: 'classic',
      source: 'preset',
      skinUrl: 'assets/skins/steve.png',
    },
    {
      id: 'preset-alex',
      title: 'Alex (Slim)',
      model: 'slim',
      source: 'preset',
      skinUrl: 'assets/skins/alex.png',
    },
  ];
  try {
    fs.writeFileSync(PRESETS_FILE, JSON.stringify(defaults, null, 2), 'utf8');
  } catch (_) {}
  return defaults;
}

function savePresets(presets) {
  ensureSkinsDir();
  fs.writeFileSync(PRESETS_FILE, JSON.stringify(presets, null, 2), 'utf8');
}

/**
 * Fetch skin and cape from Ely.by using HTTPS first (with HTTP fallback for restricted networks).
 */
async function fetchElySkin(username) {
  if (!username || !username.trim()) throw new Error('Username cannot be empty');
  const clean = username.trim();
  const httpsUrl = `https://skinsystem.ely.by/textures/${encodeURIComponent(clean)}`;
  const httpUrl = `http://skinsystem.ely.by/textures/${encodeURIComponent(clean)}`;

  try {
    let metaBuffer = null;
    try {
      metaBuffer = await fetchBuffer(httpsUrl, 15000);
    } catch (err) {
      if (err.status === 204 || err.status === 404) {
        metaBuffer = null;
      } else {
        metaBuffer = await fetchBuffer(httpUrl, 15000).catch((err2) => {
          if (err2.status === 204 || err2.status === 404) return null;
          throw err2;
        });
      }
    }

    if (!metaBuffer) {
      throw new Error(`No account or active skin found on Ely.by for "${clean}".`);
    }

    let meta = null;
    try {
      meta = JSON.parse(metaBuffer.toString('utf8'));
    } catch (_) {
      throw new Error('Received unexpected response format from Ely.by.');
    }

    if (!meta || !meta.SKIN || !meta.SKIN.url) {
      throw new Error(`User "${clean}" does not have an active skin uploaded on Ely.by.`);
    }

    const rawSkinUrl = meta.SKIN.url;
    const preferredSkinUrl = rawSkinUrl.startsWith('http://') ? rawSkinUrl.replace('http://', 'https://') : rawSkinUrl;
    let skinBuf;
    try {
      skinBuf = await fetchBuffer(preferredSkinUrl, 18000);
    } catch (_) {
      skinBuf = await fetchBuffer(rawSkinUrl, 18000);
    }

    const inspect = inspectSkinBuffer(skinBuf);
    if (!inspect.valid) throw new Error(inspect.error || 'Invalid skin received from Ely.by');

    const model = (meta.SKIN.metadata && meta.SKIN.metadata.model === 'slim') ? 'slim' : 'classic';

    ensureSkinsDir();
    const localSkinPath = path.join(SKINS_DIR, `ely_${clean.toLowerCase()}.png`);
    fs.writeFileSync(localSkinPath, skinBuf);

    let capeDataUrl = null;
    let localCapePath = null;
    if (meta.CAPE && meta.CAPE.url) {
      try {
        const rawCapeUrl = meta.CAPE.url;
        const preferredCapeUrl = rawCapeUrl.startsWith('http://') ? rawCapeUrl.replace('http://', 'https://') : rawCapeUrl;
        const capeBuf = await fetchBuffer(preferredCapeUrl, 12000).catch(() => fetchBuffer(rawCapeUrl, 12000));
        if (capeBuf && capeBuf.length > 24 && capeBuf[0] === 0x89 && capeBuf[1] === 0x50) {
          localCapePath = path.join(SKINS_DIR, `ely_cape_${clean.toLowerCase()}.png`);
          fs.writeFileSync(localCapePath, capeBuf);
          capeDataUrl = `data:image/png;base64,${capeBuf.toString('base64')}`;
        }
      } catch (_) {}
    }

    return {
      success: true,
      username: clean,
      source: 'ely',
      skinUrl: `data:image/png;base64,${skinBuf.toString('base64')}`,
      capeUrl: capeDataUrl,
      localSkinPath,
      localCapePath,
      model,
    };
  } catch (err) {
    throw new Error(`Ely.by: ${err.message}`);
  }
}

/**
 * Fetch official Minecraft skin & slim/classic model from Mojang SessionServer, with fast fallbacks.
 */
async function fetchMojangSkin(username) {
  if (!username || !username.trim()) throw new Error('Username cannot be empty');
  const clean = username.trim();

  let skinBuf = null;
  let capeDataUrl = null;
  let localCapePath = null;
  let resolvedName = clean;
  let model = 'classic';

  // 1. Primary: Official Mojang API -> SessionServer (gives exact skin, cape, and slim/classic metadata)
  try {
    let uuid = null;
    try {
      const profBuf = await fetchBuffer(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(clean)}`, 8000);
      const prof = JSON.parse(profBuf.toString('utf8'));
      if (prof && prof.id) {
        uuid = prof.id;
        resolvedName = prof.name || clean;
      }
    } catch (e) {
      if (e.status === 404 || e.status === 204) {
        throw new Error(`Minecraft player "${clean}" does not exist.`);
      }
      // Fallback UUID lookup via PlayerDB if api.mojang.com is rate-limited
      const pdbBuf = await fetchBuffer(`https://playerdb.co/api/player/minecraft/${encodeURIComponent(clean)}`, 8000);
      const pdb = JSON.parse(pdbBuf.toString('utf8'));
      if (pdb && pdb.data && pdb.data.player && pdb.data.player.raw_id) {
        uuid = pdb.data.player.raw_id;
        resolvedName = pdb.data.player.username || clean;
      }
    }

    if (uuid) {
      const sessBuf = await fetchBuffer(`https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(uuid)}`, 8000);
      const sess = JSON.parse(sessBuf.toString('utf8'));
      const texProp = Array.isArray(sess.properties) ? sess.properties.find((p) => p.name === 'textures') : null;
      if (texProp && texProp.value) {
        const decoded = JSON.parse(Buffer.from(texProp.value, 'base64').toString('utf8'));
        if (decoded && decoded.textures && decoded.textures.SKIN && decoded.textures.SKIN.url) {
          const skinUrl = decoded.textures.SKIN.url.replace(/^http:\/\//i, 'https://');
          skinBuf = await fetchBuffer(skinUrl, 12000);
          model = decoded.textures.SKIN.metadata && decoded.textures.SKIN.metadata.model === 'slim' ? 'slim' : 'classic';
        }
        if (decoded && decoded.textures && decoded.textures.CAPE && decoded.textures.CAPE.url) {
          try {
            const cUrl = decoded.textures.CAPE.url.replace(/^http:\/\//i, 'https://');
            const cBuf = await fetchBuffer(cUrl, 8000);
            if (cBuf && cBuf.length > 24 && cBuf[0] === 0x89) {
              ensureSkinsDir();
              localCapePath = path.join(SKINS_DIR, `mojang_cape_${resolvedName.toLowerCase()}.png`);
              fs.writeFileSync(localCapePath, cBuf);
              capeDataUrl = `data:image/png;base64,${cBuf.toString('base64')}`;
            }
          } catch (_) {}
        }
      }
    }
  } catch (primaryErr) {
    if (primaryErr.message && primaryErr.message.includes('does not exist')) {
      throw primaryErr;
    }
  }

  // 2. Fallback: mc-heads.net -> minotar.net
  if (!skinBuf) {
    const fallbacks = [
      `https://mc-heads.net/skin/${encodeURIComponent(clean)}`,
      `https://minotar.net/skin/${encodeURIComponent(clean)}`,
    ];
    let lastErr = null;
    for (const fbUrl of fallbacks) {
      try {
        skinBuf = await fetchBuffer(fbUrl, 8000);
        if (skinBuf) break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!skinBuf) {
      throw new Error(`Could not fetch Minecraft skin for "${clean}"${lastErr ? `: ${lastErr.message}` : ''}`);
    }
  }

  const inspect = inspectSkinBuffer(skinBuf);
  if (!inspect.valid) throw new Error(inspect.error || 'Invalid skin format');

  ensureSkinsDir();
  const localSkinPath = path.join(SKINS_DIR, `mojang_${resolvedName.toLowerCase()}.png`);
  fs.writeFileSync(localSkinPath, skinBuf);

  return {
    success: true,
    username: resolvedName,
    source: 'mojang',
    skinUrl: `data:image/png;base64,${skinBuf.toString('base64')}`,
    capeUrl: capeDataUrl,
    localSkinPath,
    localCapePath,
    model,
  };
}

/**
 * Save custom local skin from a file path and equip it on the target account.
 */
async function saveCustomSkinFile(accountId, filePath, model = 'classic') {
  if (!fs.existsSync(filePath)) throw new Error('Selected file does not exist');
  const buf = fs.readFileSync(filePath);
  const inspect = inspectSkinBuffer(buf);
  if (!inspect.valid) throw new Error(inspect.error || 'Not a valid Minecraft skin image');

  ensureSkinsDir();
  const destPath = path.join(SKINS_DIR, `${accountId}.png`);
  fs.writeFileSync(destPath, buf);

  // Clear any old cape when importing a fresh custom skin file
  const capePath = path.join(SKINS_DIR, `${accountId}_cape.png`);
  if (fs.existsSync(capePath)) {
    try { fs.unlinkSync(capePath); } catch (_) {}
  }

  const accounts = loadAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (acc) {
    acc.skinPath = destPath;
    acc.skinModel = model || 'classic';
    acc.skinSource = 'custom';
    acc.elyEnabled = acc.type === 'ely' ? false : false;
    acc.skinUpdatedAt = new Date().toISOString();
    saveAccounts(accounts);
  }

  return {
    success: true,
    localSkinPath: destPath,
    skinUrl: `data:image/png;base64,${buf.toString('base64')}`,
    model: model || 'classic',
    source: 'custom',
  };
}

/**
 * Applies skin (and optional cape) data to an account safely across both dev and packaged ASAR builds.
 */
async function applySkinToAccount(accountId, { source, username, model = 'classic', dataUrl, localPath, capeUrl }) {
  ensureSkinsDir();
  const accounts = loadAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error('Account not found');

  const destPath = path.join(SKINS_DIR, `${accountId}.png`);
  const destCapePath = path.join(SKINS_DIR, `${accountId}_cape.png`);
  let written = false;

  if (dataUrl && dataUrl.startsWith('data:image/png;base64,')) {
    const b64 = dataUrl.slice('data:image/png;base64,'.length);
    const buf = Buffer.from(b64, 'base64');
    const inspect = inspectSkinBuffer(buf);
    if (!inspect.valid) throw new Error(inspect.error || 'Invalid skin data');
    fs.writeFileSync(destPath, buf);
    written = true;
  } else if (localPath) {
    const resolved = resolveBundledSkinPath(localPath);
    if (resolved) {
      const buf = fs.readFileSync(resolved);
      fs.writeFileSync(destPath, buf);
      written = true;
    }
  } else if (dataUrl && (dataUrl.endsWith('.png') || dataUrl.includes('skins/'))) {
    const resolved = resolveBundledSkinPath(dataUrl);
    if (resolved) {
      const buf = fs.readFileSync(resolved);
      fs.writeFileSync(destPath, buf);
      written = true;
    }
  }

  if (!written && !fs.existsSync(destPath)) {
    const fallback = resolveBundledSkinPath(model === 'slim' ? 'assets/skins/alex.png' : 'assets/skins/steve.png');
    if (fallback) {
      fs.writeFileSync(destPath, fs.readFileSync(fallback));
    }
  }

  // Handle cape persistence
  if (capeUrl && capeUrl.startsWith('data:image/png;base64,')) {
    const capeBuf = Buffer.from(capeUrl.slice('data:image/png;base64,'.length), 'base64');
    fs.writeFileSync(destCapePath, capeBuf);
  } else if (source === 'ely' && username) {
    const cachedElyCape = path.join(SKINS_DIR, `ely_cape_${username.trim().toLowerCase()}.png`);
    if (fs.existsSync(cachedElyCape)) {
      fs.writeFileSync(destCapePath, fs.readFileSync(cachedElyCape));
    } else if (fs.existsSync(destCapePath)) {
      try { fs.unlinkSync(destCapePath); } catch (_) {}
    }
  } else if (source === 'mojang' && username) {
    const cachedMojangCape = path.join(SKINS_DIR, `mojang_cape_${username.trim().toLowerCase()}.png`);
    if (fs.existsSync(cachedMojangCape)) {
      fs.writeFileSync(destCapePath, fs.readFileSync(cachedMojangCape));
    } else if (fs.existsSync(destCapePath)) {
      try { fs.unlinkSync(destCapePath); } catch (_) {}
    }
  } else if (fs.existsSync(destCapePath)) {
    try { fs.unlinkSync(destCapePath); } catch (_) {}
  }

  acc.skinPath = destPath;
  acc.skinModel = model === 'slim' ? 'slim' : 'classic';
  acc.skinSource = source || 'custom';

  if (source === 'ely') {
    acc.elyUsername = username || acc.elyUsername || acc.username;
    // Only attach remote Ely.by authserver directly if this is an authenticated Ely.by account
    // whose username matches; offline accounts use WIPE's local signed Yggdrasil skin server!
    acc.elyEnabled = acc.type === 'ely' && (!username || username.toLowerCase() === acc.username.toLowerCase());
  } else {
    acc.elyEnabled = false;
  }

  acc.skinUpdatedAt = new Date().toISOString();
  saveAccounts(accounts);

  return {
    success: true,
    accountId,
    skinPath: destPath,
    skinModel: acc.skinModel,
    skinSource: acc.skinSource,
    elyUsername: acc.elyUsername,
    skinUpdatedAt: acc.skinUpdatedAt,
  };
}

/**
 * Returns current skin & cape info for an account.
 */
function getAccountSkin(accountId) {
  const accounts = loadAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) return null;

  ensureSkinsDir();
  const localPath = (acc.skinPath && fs.existsSync(acc.skinPath))
    ? acc.skinPath
    : path.join(SKINS_DIR, `${accountId}.png`);
  const localCapePath = path.join(SKINS_DIR, `${accountId}_cape.png`);

  let dataUrl = null;
  let hasCustomFile = false;
  if (fs.existsSync(localPath)) {
    try {
      const buf = fs.readFileSync(localPath);
      dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      hasCustomFile = true;
    } catch (_) {}
  } else {
    const fallbackFile = acc.skinModel === 'slim' ? 'assets/skins/alex.png' : 'assets/skins/steve.png';
    const fallbackPath = resolveBundledSkinPath(fallbackFile);
    if (fallbackPath) {
      try {
        const buf = fs.readFileSync(fallbackPath);
        dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      } catch (_) {}
    }
  }

  let capeDataUrl = null;
  if (fs.existsSync(localCapePath)) {
    try {
      const cBuf = fs.readFileSync(localCapePath);
      capeDataUrl = `data:image/png;base64,${cBuf.toString('base64')}`;
    } catch (_) {}
  }

  return {
    accountId: acc.id,
    username: acc.username,
    model: acc.skinModel || 'classic',
    source: acc.skinSource || (acc.type === 'ely' ? 'ely' : 'default'),
    elyUsername: acc.elyUsername || (acc.type === 'ely' ? acc.username : null),
    elyEnabled: !!(acc.elyEnabled || (acc.type === 'ely' && (!acc.skinSource || acc.skinSource === 'ely'))),
    hasCustomFile,
    hasCape: !!capeDataUrl,
    capeDataUrl,
    skinPath: hasCustomFile ? localPath : null,
    dataUrl,
    skinUpdatedAt: acc.skinUpdatedAt || null,
  };
}

/**
 * Returns a map of accountId -> { dataUrl, model, source, hasCustomFile, skinUpdatedAt } for live head rendering.
 */
function getAllAccountSkins() {
  const accounts = loadAccounts();
  const map = {};
  for (const acc of accounts) {
    const info = getAccountSkin(acc.id);
    if (info && info.hasCustomFile && info.dataUrl) {
      map[acc.id] = {
        dataUrl: info.dataUrl,
        model: info.model,
        source: info.source,
        skinUpdatedAt: info.skinUpdatedAt,
      };
    }
  }
  return map;
}

module.exports = {
  fetchElySkin,
  fetchMojangSkin,
  saveCustomSkinFile,
  applySkinToAccount,
  getAccountSkin,
  getAllAccountSkins,
  loadPresets,
  savePresets,
};
