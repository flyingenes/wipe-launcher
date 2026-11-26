const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { nativeImage } = require('electron');
const { getDataDir } = require('./config');
const { loadAccounts } = require('./auth');

const SKINS_DIR = path.join(getDataDir(), 'skins');
const KEYPAIR_FILE = path.join(SKINS_DIR, 'yggdrasil_keypair.json');

let serverInstance = null;
let serverPort = 0;
let cachedKeys = null;
const remoteProfileCache = new Map();

function ensureSkinsDir() {
  if (!fs.existsSync(SKINS_DIR)) {
    fs.mkdirSync(SKINS_DIR, { recursive: true });
  }
}

function getOrCreateKeyPair() {
  if (cachedKeys) return cachedKeys;
  ensureSkinsDir();

  if (fs.existsSync(KEYPAIR_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(KEYPAIR_FILE, 'utf8'));
      if (data && data.publicKey && data.privateKey) {
        cachedKeys = data;
        return cachedKeys;
      }
    } catch (_) {}
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  cachedKeys = { publicKey, privateKey };
  try {
    fs.writeFileSync(KEYPAIR_FILE, JSON.stringify(cachedKeys, null, 2), 'utf8');
  } catch (_) {}
  return cachedKeys;
}

function signPropertyValue(valueStr) {
  const { privateKey } = getOrCreateKeyPair();
  return crypto.sign('RSA-SHA1', Buffer.from(valueStr, 'utf8'), privateKey).toString('base64');
}

function stripPemHeaders(pem) {
  return pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
}

function normalizeUuid(u) {
  return String(u || '').replace(/-/g, '').toLowerCase();
}

function getBundledFallbackSkin(model = 'classic') {
  const file = model === 'slim' ? 'alex.png' : 'steve.png';
  const p = path.join(__dirname, '..', '..', 'src', 'assets', 'skins', file);
  if (fs.existsSync(p)) {
    try {
      return fs.readFileSync(p);
    } catch (_) {}
  }
  return null;
}

function getNormalizedVanillaSkinBuffer(rawBuf) {
  if (!rawBuf || rawBuf.length < 24) return rawBuf;
  if (rawBuf[0] !== 0x89 || rawBuf[1] !== 0x50 || rawBuf[2] !== 0x4E || rawBuf[3] !== 0x47) {
    return rawBuf;
  }
  const width = rawBuf.readUInt32BE(16);
  const height = rawBuf.readUInt32BE(20);
  if (width === 64 && (height === 64 || height === 32)) {
    return rawBuf;
  }
  // Downsample HD skins (128x128, 256x256, etc.) to 64x64 / 64x32 so pure Vanilla MC renders them without dropping
  try {
    const img = nativeImage.createFromBuffer(rawBuf);
    if (!img.isEmpty()) {
      const targetH = height === Math.floor(width / 2) ? 32 : 64;
      return img.resize({ width: 64, height: targetH, quality: 'good' }).toPNG();
    }
  } catch (_) {}
  return rawBuf;
}

function resolveAccountSkinFiles(acc) {
  ensureSkinsDir();
  const accountSkin = path.join(SKINS_DIR, `${acc.id}.png`);
  const accountCape = path.join(SKINS_DIR, `${acc.id}_cape.png`);

  let skinBuf = null;
  let mtime = Date.now();

  if (acc.skinPath && fs.existsSync(acc.skinPath)) {
    try {
      skinBuf = fs.readFileSync(acc.skinPath);
      mtime = Math.floor(fs.statSync(acc.skinPath).mtimeMs);
    } catch (_) {}
  }
  if (!skinBuf && fs.existsSync(accountSkin)) {
    try {
      skinBuf = fs.readFileSync(accountSkin);
      mtime = Math.floor(fs.statSync(accountSkin).mtimeMs);
    } catch (_) {}
  }
  if (!skinBuf && acc.elyUsername) {
    const elyCached = path.join(SKINS_DIR, `ely_${acc.elyUsername.toLowerCase()}.png`);
    if (fs.existsSync(elyCached)) {
      try {
        skinBuf = fs.readFileSync(elyCached);
        mtime = Math.floor(fs.statSync(elyCached).mtimeMs);
      } catch (_) {}
    }
  }
  if (!skinBuf) {
    skinBuf = getBundledFallbackSkin(acc.skinModel || 'classic');
  }

  let capeBuf = null;
  if (fs.existsSync(accountCape)) {
    try {
      capeBuf = fs.readFileSync(accountCape);
    } catch (_) {}
  }

  return { skinBuf, capeBuf, mtime };
}

function buildSignedProfileForAccount(acc, baseUrl) {
  const cleanUuid = normalizeUuid(acc.uuid);
  const { skinBuf, capeBuf, mtime } = resolveAccountSkinFiles(acc);
  const model = acc.skinModel === 'slim' ? 'slim' : 'classic';

  const textures = {};
  if (skinBuf) {
    textures.SKIN = {
      url: `${baseUrl}/textures/skin/${encodeURIComponent(acc.id)}.png?v=${mtime}`,
    };
    if (model === 'slim') {
      textures.SKIN.metadata = { model: 'slim' };
    }
  }
  if (capeBuf) {
    textures.CAPE = {
      url: `${baseUrl}/textures/cape/${encodeURIComponent(acc.id)}.png?v=${mtime}`,
    };
  }

  const texturesPayload = {
    timestamp: Date.now(),
    profileId: cleanUuid,
    profileName: acc.username,
    signatureRequired: true,
    textures,
  };

  const value = Buffer.from(JSON.stringify(texturesPayload), 'utf8').toString('base64');
  const signature = signPropertyValue(value);

  return {
    id: cleanUuid,
    name: acc.username,
    properties: [
      {
        name: 'textures',
        value,
        signature,
      },
    ],
  };
}

function fetchJson(urlStr, options = {}, bodyStr = null, timeoutMs = 5500) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(urlStr);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.request({
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + (parsed.search || ''),
        method: options.method || 'GET',
        headers: {
          'User-Agent': 'WIPE-Launcher/11.0.0',
          'Accept': 'application/json',
          ...(options.headers || {}),
        },
        timeout: timeoutMs,
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, urlStr).toString();
          return fetchJson(next, options, bodyStr, timeoutMs).then(resolve);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) return resolve(null);
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (_) {
            resolve(null);
          }
        });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
      if (bodyStr) req.write(bodyStr);
      req.end();
    } catch (_) {
      resolve(null);
    }
  });
}

async function resolveRemoteProfileAndResign(cleanUuid) {
  const cached = remoteProfileCache.get(cleanUuid);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return cached.profile;
  }

  let remote = await fetchJson(`https://sessionserver.mojang.com/session/minecraft/profile/${cleanUuid}?unsigned=false`);
  if (!remote || !remote.id) {
    remote = await fetchJson(`https://authserver.ely.by/session/minecraft/profile/${cleanUuid}?unsigned=false`);
  }

  if (remote && remote.id && Array.isArray(remote.properties)) {
    const resigned = {
      id: normalizeUuid(remote.id),
      name: remote.name,
      properties: remote.properties.map((prop) => {
        if (prop && prop.value) {
          return {
            name: prop.name,
            value: prop.value,
            signature: signPropertyValue(prop.value),
          };
        }
        return prop;
      }),
    };
    remoteProfileCache.set(cleanUuid, { ts: Date.now(), profile: resigned });
    return resigned;
  }

  return null;
}

function readRequestBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

function sendJson(res, statusCode, obj, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    ...extraHeaders,
  });
  res.end(body);
}

async function handleYggdrasilRequest(req, res) {
  const baseUrl = `http://127.0.0.1:${serverPort}/api/yggdrasil`;
  const parsed = new URL(req.url || '/', `http://127.0.0.1:${serverPort}`);
  let pathname = parsed.pathname;

  // Strip /api/yggdrasil prefix so both root-mounted and /api/yggdrasil-mounted paths work
  if (pathname === '/api/yggdrasil' || pathname === '/api/yggdrasil/' || pathname === '/') {
    const { publicKey } = getOrCreateKeyPair();
    return sendJson(res, 200, {
      meta: {
        serverName: 'WIPE Skin System',
        implementationName: 'wipe-yggdrasil',
        implementationVersion: '11.0.0',
        'feature.non_email_login': true,
        'feature.legacy_skin_api': true,
      },
      skinDomains: [
        '127.0.0.1',
        'localhost',
        '.ely.by',
        'skinsystem.ely.by',
        '.minecraft.net',
        'textures.minecraft.net',
      ],
      signaturePublickey: publicKey,
    }, {
      'X-Authlib-Injector-API-Location': '/api/yggdrasil',
    });
  }

  if (pathname.startsWith('/api/yggdrasil/')) {
    pathname = pathname.slice('/api/yggdrasil'.length);
  }

  // 1. Serve skin PNG
  const skinMatch = pathname.match(/^\/textures\/skin\/([^/]+)\.png$/i);
  if (skinMatch) {
    const accountId = decodeURIComponent(skinMatch[1]);
    const accounts = loadAccounts();
    const acc = accounts.find((a) => a.id === accountId) || accounts[0];
    if (!acc) {
      res.writeHead(404);
      return res.end();
    }
    const { skinBuf } = resolveAccountSkinFiles(acc);
    if (!skinBuf) {
      res.writeHead(404);
      return res.end();
    }
    const outBuf = getNormalizedVanillaSkinBuffer(skinBuf);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': outBuf.length,
      'Cache-Control': 'no-cache',
    });
    return res.end(outBuf);
  }

  // 2. Serve cape PNG
  const capeMatch = pathname.match(/^\/textures\/cape\/([^/]+)\.png$/i);
  if (capeMatch) {
    const accountId = decodeURIComponent(capeMatch[1]);
    const accounts = loadAccounts();
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) {
      res.writeHead(404);
      return res.end();
    }
    const { capeBuf } = resolveAccountSkinFiles(acc);
    if (!capeBuf) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': capeBuf.length,
      'Cache-Control': 'no-cache',
    });
    return res.end(capeBuf);
  }

  // 3. Legacy skin route (/skins/MinecraftSkins/<username>.png)
  const legacySkinMatch = pathname.match(/^\/skins\/MinecraftSkins\/([^/]+)\.png$/i);
  if (legacySkinMatch) {
    const uname = decodeURIComponent(legacySkinMatch[1]).toLowerCase();
    const accounts = loadAccounts();
    const acc = accounts.find((a) => (a.username || '').toLowerCase() === uname);
    if (acc) {
      const { skinBuf } = resolveAccountSkinFiles(acc);
      if (skinBuf) {
        const outBuf = getNormalizedVanillaSkinBuffer(skinBuf);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': outBuf.length });
        return res.end(outBuf);
      }
    }
    res.writeHead(404);
    return res.end();
  }

  // 4. Profile lookup by UUID (/sessionserver/session/minecraft/profile/:uuid)
  const profileMatch = pathname.match(/^\/sessionserver\/session\/minecraft\/profile\/([a-fA-F0-9-]+)$/);
  if (profileMatch) {
    const cleanUuid = normalizeUuid(profileMatch[1]);
    const accounts = loadAccounts();
    const localAcc = accounts.find((a) => normalizeUuid(a.uuid) === cleanUuid);
    if (localAcc) {
      return sendJson(res, 200, buildSignedProfileForAccount(localAcc, baseUrl));
    }
    const remoteProfile = await resolveRemoteProfileAndResign(cleanUuid);
    if (remoteProfile) {
      return sendJson(res, 200, remoteProfile);
    }
    res.writeHead(204);
    return res.end();
  }

  // 5. Multiplayer join & LAN hasJoined
  if (pathname === '/sessionserver/session/minecraft/join' && req.method === 'POST') {
    await readRequestBody(req);
    res.writeHead(204);
    return res.end();
  }

  if (pathname === '/sessionserver/session/minecraft/hasJoined') {
    const username = parsed.searchParams.get('username') || '';
    const accounts = loadAccounts();
    const localAcc = accounts.find((a) => (a.username || '').toLowerCase() === username.toLowerCase());
    if (localAcc) {
      return sendJson(res, 200, buildSignedProfileForAccount(localAcc, baseUrl));
    }
    res.writeHead(204);
    return res.end();
  }

  // 6. Bulk profile lookup by username
  if (
    (pathname === '/api/profiles/minecraft' || pathname === '/minecraftservices/minecraft/profile/lookup/bulk/byname') &&
    req.method === 'POST'
  ) {
    const raw = await readRequestBody(req);
    let names = [];
    try {
      names = JSON.parse(raw);
    } catch (_) {}
    if (!Array.isArray(names)) names = [];

    const accounts = loadAccounts();
    const results = [];
    const unknownNames = [];

    for (const name of names) {
      if (typeof name !== 'string') continue;
      const local = accounts.find((a) => (a.username || '').toLowerCase() === name.toLowerCase());
      if (local) {
        results.push({ id: normalizeUuid(local.uuid), name: local.username });
      } else {
        unknownNames.push(name);
      }
    }

    if (unknownNames.length > 0) {
      const remoteList = await fetchJson(
        'https://api.mojang.com/profiles/minecraft',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        JSON.stringify(unknownNames.slice(0, 10))
      );
      if (Array.isArray(remoteList)) {
        for (const item of remoteList) {
          if (item && item.id && item.name) {
            results.push({ id: normalizeUuid(item.id), name: item.name });
          }
        }
      }
    }

    return sendJson(res, 200, results);
  }

  // 7. Single username lookup (/users/profiles/minecraft/:username or /minecraftservices/minecraft/profile/lookup/name/:username)
  const singleNameMatch = pathname.match(/^\/(?:users\/profiles\/minecraft|minecraftservices\/minecraft\/profile\/lookup\/name)\/([^/]+)$/);
  if (singleNameMatch) {
    const uname = decodeURIComponent(singleNameMatch[1]);
    const accounts = loadAccounts();
    const local = accounts.find((a) => (a.username || '').toLowerCase() === uname.toLowerCase());
    if (local) {
      return sendJson(res, 200, { id: normalizeUuid(local.uuid), name: local.username });
    }
    const remote = await fetchJson(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(uname)}`);
    if (remote && remote.id) {
      return sendJson(res, 200, { id: normalizeUuid(remote.id), name: remote.name });
    }
    res.writeHead(204);
    return res.end();
  }

  // 8. Modern MC 1.19 - 1.21+ Services endpoints (prevents 401 warnings & keeps multiplayer chat enabled)
  if (pathname === '/minecraftservices/player/attributes') {
    return sendJson(res, 200, {
      privileges: {
        onlineChat: { enabled: true },
        multiplayerServer: { enabled: true },
        multiplayerRealms: { enabled: true },
        telemetry: { enabled: false },
        optionalTelemetry: { enabled: false },
      },
      profanityFilterPreferences: { profanityFilterOn: false },
      banStatus: { bannedScopes: {} },
    });
  }

  if (pathname === '/minecraftservices/publickeys') {
    const { publicKey } = getOrCreateKeyPair();
    return sendJson(res, 200, {
      playerCertificateKeys: [],
      profilePropertyKeys: [{ publicKey: stripPemHeaders(publicKey) }],
    });
  }

  if (pathname === '/minecraftservices/minecraft/profile') {
    const accounts = loadAccounts();
    const acc = accounts[0];
    if (acc) {
      return sendJson(res, 200, {
        id: normalizeUuid(acc.uuid),
        name: acc.username,
        skins: [],
        capes: [],
      });
    }
  }

  if (pathname === '/minecraftservices/player/certificates' && req.method === 'POST') {
    await readRequestBody(req);
    res.writeHead(204);
    return res.end();
  }

  res.writeHead(204);
  res.end();
}

function ensureSkinServer() {
  if (serverInstance && serverPort > 0) {
    return Promise.resolve(`http://127.0.0.1:${serverPort}/api/yggdrasil`);
  }

  return new Promise((resolve, reject) => {
    getOrCreateKeyPair();
    const srv = http.createServer((req, res) => {
      handleYggdrasilRequest(req, res).catch((err) => {
        console.warn('[WIPE/SKINSERVER] Request error:', err.message);
        if (!res.headersSent) {
          res.writeHead(500);
          res.end();
        }
      });
    });

    srv.on('error', (err) => {
      serverInstance = null;
      serverPort = 0;
      reject(err);
    });

    srv.listen(0, '127.0.0.1', () => {
      serverInstance = srv;
      serverPort = srv.address().port;
      console.log(`[WIPE/SKINSERVER] Local Yggdrasil skin server listening on http://127.0.0.1:${serverPort}/api/yggdrasil`);
      resolve(`http://127.0.0.1:${serverPort}/api/yggdrasil`);
    });
  });
}

function stopSkinServer() {
  if (serverInstance) {
    try {
      serverInstance.close();
    } catch (_) {}
    serverInstance = null;
    serverPort = 0;
  }
}

module.exports = {
  ensureSkinServer,
  stopSkinServer,
};
