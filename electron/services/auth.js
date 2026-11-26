const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getDataDir } = require('./config');

const ACCOUNTS_FILE = path.join(getDataDir(), 'accounts.json');

/**
 * Calculates standard Minecraft Offline UUID (RFC 4122 v3 MD5)
 * UUID.nameUUIDFromBytes(("OfflinePlayer:" + username).getBytes(StandardCharsets.UTF_8))
 */
function getOfflineUUID(username) {
  const hash = crypto.createHash('md5').update('OfflinePlayer:' + username, 'utf8').digest();
  const bytes = Buffer.from(hash);
  bytes[6] = (bytes[6] & 0x0f) | 0x30; // Version 3
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant RFC 4122
  const hex = bytes.toString('hex');
  return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20, 32)}`;
}

/**
 * Validates Minecraft username according to standard rules
 */
function validateUsername(username) {
  if (!username || typeof username !== 'string') {
    return { valid: false, reason: 'Username cannot be empty.' };
  }
  const trimmed = username.trim();
  if (trimmed.length < 3 || trimmed.length > 16) {
    return { valid: false, reason: 'Username must be 3 to 16 characters long.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(trimmed)) {
    return { valid: false, reason: 'Username can only contain letters, numbers, and underscores.' };
  }
  return { valid: true, username: trimmed };
}

function loadAccounts() {
  if (fs.existsSync(ACCOUNTS_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
      if (Array.isArray(data)) {
        let accounts = data;
        if (accounts.length === 0) {
          // Reseed with default account
          const defaultUUID = getOfflineUUID('WipePlayer');
          accounts = [{
            id: 'acc-default',
            username: 'WipePlayer',
            uuid: defaultUUID,
            type: 'offline',
            skinUrl: 'https://mc-heads.net/avatar/WipePlayer/64'
          }];
          saveAccounts(accounts);
        }
        return accounts;
      }
    } catch (e) {
      console.error('[WIPE/AUTH] Error loading accounts:', e);
    }
  }

  // Default initial offline cracked account
  const defaultAcc = {
    id: 'acc-' + Date.now(),
    username: 'WipePlayer',
    uuid: getOfflineUUID('WipePlayer'),
    accessToken: 'null',
    type: 'offline', // 'offline' | 'microsoft'
    createdAt: new Date().toISOString(),
    avatarUrl: 'https://mc-heads.net/avatar/WipePlayer/64',
  };
  saveAccounts([defaultAcc]);
  return [defaultAcc];
}

function saveAccounts(accounts) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), 'utf8');
}

function addOfflineAccount(rawUsername) {
  const check = validateUsername(rawUsername);
  if (!check.valid) {
    throw new Error(check.reason);
  }

  const username = check.username;
  const accounts = loadAccounts();

  // Check if account with same username already exists
  const existing = accounts.find(a => a.username.toLowerCase() === username.toLowerCase() && a.type === 'offline');
  if (existing) {
    return existing;
  }

  const newAcc = {
    id: 'acc-' + Date.now(),
    username,
    uuid: getOfflineUUID(username),
    accessToken: 'null',
    type: 'offline',
    createdAt: new Date().toISOString(),
    avatarUrl: `https://mc-heads.net/avatar/${username}/64`,
  };

  accounts.push(newAcc);
  saveAccounts(accounts);
  return newAcc;
}

/**
 * Authenticates with Ely.by via the official Yggdrasil-compatible auth server
 */
function loginElyAccount(usernameOrEmail, password) {
  return new Promise((resolve, reject) => {
    if (!usernameOrEmail || !usernameOrEmail.trim()) {
      return reject(new Error('Please enter your Ely.by username or email.'));
    }
    if (!password) {
      return reject(new Error('Please enter your Ely.by password.'));
    }

    const payload = JSON.stringify({
      agent: { name: 'Minecraft', version: 1 },
      username: usernameOrEmail.trim(),
      password,
      clientToken: crypto.randomUUID().replace(/-/g, ''),
      requestUser: true,
    });

    const https = require('https');
    const req = https.request('https://authserver.ely.by/auth/authenticate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'User-Agent': 'WIPE-Launcher/11.0.0',
      },
      timeout: 25000,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const body = JSON.parse(data);
          if (res.statusCode !== 200) {
            const msg = body.errorMessage || body.error || `Authentication failed (HTTP ${res.statusCode})`;
            return reject(new Error(msg));
          }

          const username = (body.selectedProfile && body.selectedProfile.name) || (body.user && body.user.username) || usernameOrEmail.trim();
          const uuid = (body.selectedProfile && body.selectedProfile.id) || crypto.randomUUID().replace(/-/g, '');

          const accounts = loadAccounts();
          let acc = accounts.find((a) => (a.uuid === uuid || a.username.toLowerCase() === username.toLowerCase()) && a.type === 'ely');
          if (acc) {
            acc.username = username;
            acc.uuid = uuid;
            acc.accessToken = body.accessToken;
            acc.clientToken = body.clientToken;
            acc.elyEnabled = true;
            acc.elyUsername = username;
            acc.skinSource = 'ely';
            acc.updatedAt = new Date().toISOString();
          } else {
            acc = {
              id: 'ely-' + Date.now(),
              username,
              uuid,
              accessToken: body.accessToken,
              clientToken: body.clientToken,
              type: 'ely',
              elyEnabled: true,
              elyUsername: username,
              skinSource: 'ely',
              createdAt: new Date().toISOString(),
              avatarUrl: `https://mc-heads.net/avatar/${username}/64`,
            };
            accounts.push(acc);
          }
          saveAccounts(accounts);
          resolve(acc);
        } catch (e) {
          reject(new Error('Invalid response from Ely.by auth server'));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Connection to Ely.by auth server timed out'));
    });
    req.on('error', (e) => reject(new Error(`Could not connect to Ely.by: ${e.message}`)));
    req.write(payload);
    req.end();
  });
}

const http = require('http');
const https = require('https');
const { shell } = require('electron');

const ELY_OAUTH_CLIENT_ID = 'tlauncher';
const ELY_OAUTH_CLIENT_SECRET = 'SbOVmJHBCjMV1NsewphGgA2SbyrVjN7IBcOte6b1HR7JGup2';

let currentOAuthServer = null;

function cancelElyOAuth() {
  if (currentOAuthServer) {
    try {
      currentOAuthServer.close();
    } catch (_) {}
    currentOAuthServer = null;
  }
}

function httpsPostForm(urlStr, formParams, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const payload = new URLSearchParams(formParams).toString();
    const parsed = new URL(urlStr);
    const req = https.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + (parsed.search || ''),
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(payload),
        'User-Agent': 'LegacyLauncher/1.8 (WIPE-Launcher)',
        'Accept': 'application/json',
      },
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const parsedData = JSON.parse(data);
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(parsedData.message || parsedData.error || `HTTP ${res.statusCode}`));
          }
          resolve(parsedData);
        } catch (_) {
          reject(new Error(`Invalid JSON response from Ely.by (HTTP ${res.statusCode})`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request to Ely.by token endpoint timed out'));
    });
    req.on('error', (err) => reject(new Error(`Connection error: ${err.message}`)));
    req.write(payload);
    req.end();
  });
}

function httpsGetJson(urlStr, bearerToken, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const req = https.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + (parsed.search || ''),
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${bearerToken}`,
        'User-Agent': 'LegacyLauncher/1.8 (WIPE-Launcher)',
        'Accept': 'application/json',
      },
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const parsedData = JSON.parse(data);
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(parsedData.message || parsedData.error || `HTTP ${res.statusCode}`));
          }
          resolve(parsedData);
        } catch (_) {
          reject(new Error(`Invalid JSON response from Ely.by (HTTP ${res.statusCode})`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request to Ely.by info endpoint timed out'));
    });
    req.on('error', (err) => reject(new Error(`Connection error: ${err.message}`)));
    req.end();
  });
}

function startElyOAuth() {
  cancelElyOAuth();

  return new Promise((resolve, reject) => {
    const state = Math.floor(Math.random() * 1000000000);
    const server = http.createServer();
    currentOAuthServer = server;
    let serverPort = 0;

    const timeoutTimer = setTimeout(() => {
      cancelElyOAuth();
      reject(new Error('Ely.by authorization was cancelled or timed out.'));
    }, 120000);

    server.on('request', async (req, res) => {
      try {
        const reqUrl = new URL(req.url, `http://127.0.0.1:${serverPort}/`);
        const queryCode = reqUrl.searchParams.get('code');
        const queryState = reqUrl.searchParams.get('state');

        if (!queryCode || String(queryState) !== String(state)) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Bad Request: Invalid state or authorization code');
          return;
        }

        const successHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>WIPE Launcher</title><style>body{background:#080809;color:#f0f0f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;}.card{background:#111113;border:1px solid rgba(255,255,255,0.09);padding:40px 52px;border-radius:22px;box-shadow:0 24px 60px rgba(0,0,0,0.75);}h2{margin:0 0 10px;color:#f2f2f4;font-weight:700;}p{margin:0;color:#9e9ea6;font-size:15px;}</style></head><body><div class="card"><h2>Authorization Successful</h2><p>You can close this tab and return to WIPE Launcher.</p></div></body></html>`;

        res.writeHead(302, {
          'Location': 'https://account.ely.by/oauth2/code/success?appName=WIPE%20Launcher',
          'Content-Type': 'text/html; charset=utf-8',
        });
        res.end(successHtml);

        clearTimeout(timeoutTimer);
        cancelElyOAuth();

        // 1. Exchange code for access_token
        const redirectUri = `http://127.0.0.1:${serverPort}/`;
        const tokenRes = await httpsPostForm('https://account.ely.by/api/oauth2/v1/token', {
          grant_type: 'authorization_code',
          client_id: ELY_OAUTH_CLIENT_ID,
          client_secret: ELY_OAUTH_CLIENT_SECRET,
          code: queryCode,
          state: String(state),
          redirect_uri: redirectUri,
        });

        // 2. Fetch user profile from account info endpoint
        const info = await httpsGetJson('https://account.ely.by/api/account/v1/info', tokenRes.access_token);
        if (!info || !info.username) {
          throw new Error('Could not retrieve username from Ely.by account.');
        }

        const username = info.username;
        const rawUuid = info.uuid || getOfflineUUID(username);
        const uuid = rawUuid.replace(/-/g, '');

        const accounts = loadAccounts();
        let acc = accounts.find((a) => (a.uuid === uuid || a.username.toLowerCase() === username.toLowerCase()) && a.type === 'ely');
        if (acc) {
          acc.username = username;
          acc.uuid = uuid;
          acc.accessToken = tokenRes.access_token;
          acc.refreshToken = tokenRes.refresh_token;
          acc.elyEnabled = true;
          acc.elyId = info.id;
          acc.elyUsername = username;
          acc.skinSource = 'ely';
          acc.updatedAt = new Date().toISOString();
        } else {
          acc = {
            id: 'ely-' + (info.id || Date.now()),
            username,
            uuid,
            accessToken: tokenRes.access_token,
            refreshToken: tokenRes.refresh_token,
            type: 'ely',
            elyEnabled: true,
            elyId: info.id,
            elyUsername: username,
            skinSource: 'ely',
            createdAt: new Date().toISOString(),
            avatarUrl: `https://mc-heads.net/avatar/${username}/64`,
          };
          accounts.push(acc);
        }
        saveAccounts(accounts);
        resolve(acc);
      } catch (err) {
        clearTimeout(timeoutTimer);
        cancelElyOAuth();
        reject(err);
      }
    });

    server.listen(0, '127.0.0.1', () => {
      serverPort = server.address().port;
      const redirectUri = `http://127.0.0.1:${serverPort}/`;
      const authUrl = `https://account.ely.by/oauth2/v1?client_id=${ELY_OAUTH_CLIENT_ID}&response_type=code&scope=account_info+minecraft_server_session&redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}&prompt=select_account`;
      shell.openExternal(authUrl);
    });

    server.on('error', (err) => {
      clearTimeout(timeoutTimer);
      cancelElyOAuth();
      reject(new Error(`Failed to bind local server: ${err.message}`));
    });
  });
}

async function refreshElyTokenIfNeeded(account) {
  if (!account || account.type !== 'ely' || !account.refreshToken) return account;
  const lastRefreshed = account.tokenRefreshedAt ? new Date(account.tokenRefreshedAt).getTime() : 0;
  if (lastRefreshed && Date.now() - lastRefreshed < 25 * 60 * 1000) {
    return account;
  }
  try {
    const tokenRes = await httpsPostForm('https://account.ely.by/api/oauth2/v1/token', {
      grant_type: 'refresh_token',
      client_id: ELY_OAUTH_CLIENT_ID,
      client_secret: ELY_OAUTH_CLIENT_SECRET,
      refresh_token: account.refreshToken,
    }, 10000);
    if (tokenRes && tokenRes.access_token) {
      const accounts = loadAccounts();
      const target = accounts.find((a) => a.id === account.id);
      account.accessToken = tokenRes.access_token;
      if (tokenRes.refresh_token) account.refreshToken = tokenRes.refresh_token;
      account.tokenRefreshedAt = new Date().toISOString();
      if (target) {
        target.accessToken = account.accessToken;
        target.refreshToken = account.refreshToken;
        target.tokenRefreshedAt = account.tokenRefreshedAt;
        saveAccounts(accounts);
      }
    }
  } catch (e) {
    console.warn('[WIPE/AUTH] Could not refresh Ely.by token (using cached token):', e.message);
  }
  return account;
}

function removeAccount(accountId) {
  let accounts = loadAccounts();
  accounts = accounts.filter(a => a.id !== accountId);
  saveAccounts(accounts);
  return accounts;
}

module.exports = {
  getOfflineUUID,
  validateUsername,
  loadAccounts,
  saveAccounts,
  addOfflineAccount,
  loginElyAccount,
  startElyOAuth,
  cancelElyOAuth,
  refreshElyTokenIfNeeded,
  removeAccount,
};
