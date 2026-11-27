const { app, BrowserWindow, ipcMain, shell, dialog, screen } = require('electron');
const path = require('path');
const { loadConfig, saveConfig, getDataDir } = require('./services/config');
const { loadAccounts, addOfflineAccount, removeAccount, loginElyAccount, startElyOAuth, cancelElyOAuth } = require('./services/auth');
const { loadInstances, createInstance, deleteInstance, getInstanceFolder, getInstalledMods, toggleMod } = require('./services/instances');
const { getVersionManifest } = require('./services/mojang');
const { searchModrinth, getProjectDetails, checkModDependencies, installModrinthProject, getInstalledContent } = require('./services/modrinth');
const { findSystemJavaInstallations } = require('./services/java');
const { launchInstance } = require('./services/launcher');
const { initDiscordRPC, setPlayingPresence, setIdlePresence, clearPresence, destroyDiscordRPC } = require('./services/discord');
const { getAllGalleryItems, openGalleryFile, openGalleryFolder, deleteGalleryItem } = require('./services/gallery');
const skins = require('./services/skins');
const { stopSkinServer } = require('./services/skinServer');
const {
  RELEASES_PAGE_URL,
  checkForUpdates,
  downloadUpdateAsset,
  cancelUpdateDownload,
  applyDownloadedUpdate,
} = require('./services/updater');

let mainWindow = null;
let splashWindow = null;
let runningGameProcess = null;
let splashStartTime = 0;

process.on('uncaughtException', (err) => {
  console.error('[WIPE/CRASH]', err);
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function createSplashWindow() {
  splashStartTime = Date.now();
  splashWindow = new BrowserWindow({
    width: 620,
    height: 350,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    show: false,
    center: true,
    backgroundColor: '#00000000',
    title: 'WIPE Launcher',
    icon: path.join(__dirname, '..', 'wipe.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  const splashPath = path.join(__dirname, '..', 'src', 'splash.html');
  splashWindow.loadFile(splashPath);

  splashWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.show();
      splashWindow.focus();
    }
  });

  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

let activeResizeTimer = null;

function stopWindowResizeLoop() {
  if (activeResizeTimer) {
    clearInterval(activeResizeTimer);
    activeResizeTimer = null;
  }
}

function sendWindowState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const maximized = mainWindow.isMaximized() || mainWindow.isFullScreen();
    mainWindow.webContents.send('window:state', { maximized });
  }
}

function createWindow() {
  console.log('[WIPE] Creating main window...');
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 800,
    minWidth: 1020,
    minHeight: 670,
    frame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: false,
    show: false,
    backgroundColor: '#00000000',
    title: 'WIPE Launcher',
    icon: path.join(__dirname, '..', 'wipe.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.on('maximize', () => {
    stopWindowResizeLoop();
    sendWindowState();
  });
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', () => {
    stopWindowResizeLoop();
    sendWindowState();
  });
  mainWindow.on('leave-full-screen', sendWindowState);
  mainWindow.on('blur', stopWindowResizeLoop);

  const htmlPath = path.join(__dirname, '..', 'src', 'index.html');
  console.log('[WIPE] Loading file:', htmlPath);
  mainWindow.loadFile(htmlPath);

  setTimeout(() => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      sendWindowState();
    }
  }, 8000);

  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[WIPE] UI Loaded successfully.');
    sendWindowState();
    const elapsed = Date.now() - splashStartTime;
    const remainingTime = Math.max(0, 2900 - elapsed);

    setTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
        splashWindow = null;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
        sendWindowState();
      }
    }, remainingTime);
  });

  mainWindow.on('closed', () => {
    stopWindowResizeLoop();
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  console.log('[WIPE] App ready.');
  createSplashWindow();
  createWindow();
  initDiscordRPC().then(() => setIdlePresence());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    stopSkinServer();
    destroyDiscordRPC();
    app.quit();
  }
});

// Window Controls
ipcMain.on('window:minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window:maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
});

ipcMain.on('window:close', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('window:getState', () => ({
  maximized: Boolean(mainWindow && !mainWindow.isDestroyed() && (mainWindow.isMaximized() || mainWindow.isFullScreen())),
}));

ipcMain.on('window:startResize', (_e, edge) => {
  stopWindowResizeLoop();
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  const validEdges = new Set(['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']);
  if (!validEdges.has(edge)) return;

  const startCursor = screen.getCursorScreenPoint();
  const startBounds = mainWindow.getBounds();
  const [minW, minH] = mainWindow.getMinimumSize();

  activeResizeTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized()) {
      stopWindowResizeLoop();
      return;
    }
    const cur = screen.getCursorScreenPoint();
    const dx = cur.x - startCursor.x;
    const dy = cur.y - startCursor.y;

    let { x, y, width, height } = startBounds;
    if (edge.includes('e')) {
      width = Math.max(minW, startBounds.width + dx);
    }
    if (edge.includes('s')) {
      height = Math.max(minH, startBounds.height + dy);
    }
    if (edge.includes('w')) {
      const nextW = Math.max(minW, startBounds.width - dx);
      x = startBounds.x + (startBounds.width - nextW);
      width = nextW;
    }
    if (edge.includes('n')) {
      const nextH = Math.max(minH, startBounds.height - dy);
      y = startBounds.y + (startBounds.height - nextH);
      height = nextH;
    }
    mainWindow.setBounds({ x, y, width, height });
  }, 16);
});

ipcMain.on('window:stopResize', () => {
  stopWindowResizeLoop();
});

ipcMain.on('splash:progress', (event, data) => {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.webContents.send('splash:update', data);
  }
});

const os = require('os');

// System Info
ipcMain.handle('system:getInfo', () => ({
  username: os.userInfo().username || process.env.USERNAME || 'Boss',
  hostname: os.hostname(),
  platform: process.platform,
  totalMemGb: Math.round(os.totalmem() / (1024 * 1024 * 1024)),
  freeMemGb: Math.round(os.freemem() / (1024 * 1024 * 1024)),
  appVersion: app.getVersion(),
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
}));

// Auto Updater (GitHub Releases)
ipcMain.handle('updater:check', async (_e, opts) => checkForUpdates(opts));
ipcMain.handle('updater:download', async (_e, downloadUrl, assetName, expectedSize) =>
  downloadUpdateAsset(
    downloadUrl,
    assetName,
    (prog) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:progress', prog);
      }
    },
    expectedSize
  )
);
ipcMain.handle('updater:cancel', () => cancelUpdateDownload());
ipcMain.handle('updater:install', (_e, filePath) => {
  try {
    stopWindowResizeLoop();
    stopSkinServer();
    destroyDiscordRPC();
  } catch (_) {}
  return applyDownloadedUpdate(filePath);
});
ipcMain.handle('updater:openExternal', (_e, url) => {
  const safeUrl = typeof url === 'string' && url.startsWith('https://github.com/') ? url : RELEASES_PAGE_URL;
  return shell.openExternal(safeUrl);
});

// Config
ipcMain.handle('config:get', () => loadConfig());
ipcMain.handle('config:save', (e, cfg) => {
  saveConfig(cfg);
  return cfg;
});

// Accounts
ipcMain.handle('auth:getAccounts', () => loadAccounts());
ipcMain.handle('auth:addOffline', (e, username) => addOfflineAccount(username));
ipcMain.handle('auth:loginEly', (e, username, password) => loginElyAccount(username, password));
ipcMain.handle('auth:startElyOAuth', () => startElyOAuth());
ipcMain.handle('auth:cancelElyOAuth', () => cancelElyOAuth());
ipcMain.handle('auth:remove', (e, accountId) => removeAccount(accountId));

// Instances
ipcMain.handle('instances:getAll', () => loadInstances());
ipcMain.handle('instances:create', (e, data) => createInstance(data));
ipcMain.handle('instances:delete', (e, id) => deleteInstance(id));
ipcMain.handle('instances:openFolder', (e, id) => {
  const folder = getInstanceFolder(id);
  shell.openPath(folder);
  return folder;
});
ipcMain.handle('instances:getMods', (e, id) => getInstalledMods(id));
ipcMain.handle('instances:toggleMod', (e, id, fileName) => toggleMod(id, fileName));

// Mojang
ipcMain.handle('mojang:getManifest', () => getVersionManifest());

// Modrinth
ipcMain.handle('modrinth:search', (e, params) => searchModrinth(params));
ipcMain.handle('modrinth:getDetails', (e, projectId) => getProjectDetails(projectId));
ipcMain.handle('modrinth:checkDependencies', (e, instanceId, projectId, versionNumber) => checkModDependencies(instanceId, projectId, versionNumber));
ipcMain.handle('modrinth:install', (e, instanceId, projectId, versionId) => installModrinthProject(instanceId, projectId, versionId));
ipcMain.handle('modrinth:installed', (e, instanceId) => getInstalledContent(instanceId));

// Skins & Ely.by
ipcMain.handle('skins:getActive', (e, accountId) => skins.getAccountSkin(accountId));
ipcMain.handle('skins:getAll', () => skins.getAllAccountSkins());
ipcMain.handle('skins:getPresets', () => skins.loadPresets());
ipcMain.handle('skins:fetchEly', (e, username) => skins.fetchElySkin(username));
ipcMain.handle('skins:fetchMojang', (e, username) => skins.fetchMojangSkin(username));
ipcMain.handle('skins:saveCustom', (e, accountId, filePath, model) => skins.saveCustomSkinFile(accountId, filePath, model));
ipcMain.handle('skins:apply', (e, accountId, data) => skins.applySkinToAccount(accountId, data));
ipcMain.handle('dialog:selectSkinFile', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Minecraft Skin (.png)',
    filters: [{ name: 'Minecraft Skin', extensions: ['png'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

// Java
ipcMain.handle('java:getInstalled', () => findSystemJavaInstallations());
ipcMain.handle('dialog:selectJavaFile', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Java Executable (javaw.exe or java.exe)',
    filters: [{ name: 'Java Executable', extensions: ['exe'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

// Game Launch
ipcMain.handle('game:launch', async (e, instanceId, accountId) => {
  if (runningGameProcess) {
    throw new Error('A Minecraft instance is already running.');
  }

  const instances = loadInstances();
  const accounts = loadAccounts();
  const config = loadConfig();

  const instance = instances.find(i => i.id === instanceId) || instances[0];
  const account = accounts.find(a => a.id === accountId) || accounts[0];

  if (!instance) throw new Error('No valid Minecraft instance selected.');
  if (!account) throw new Error('No valid player account selected.');

  try {
    runningGameProcess = await launchInstance(
      instance,
      account,
      (log) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('game:log', log);
        }
      },
      (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('game:progress', prog);
        }
      },
      (readyData) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('game:ready', readyData);
        }
      }
    );

    // Set Discord Rich Presence
    setPlayingPresence(instance, account);

    runningGameProcess.on('close', (code) => {
      runningGameProcess = null;
      setIdlePresence();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('game:exit', code);
      }
    });

    if (config.closeOnLaunch && mainWindow) {
      mainWindow.hide();
      runningGameProcess.on('close', () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
      });
    }

    return { success: true };
  } catch (err) {
    runningGameProcess = null;
    throw err;
  }
});

// Gallery
ipcMain.handle('gallery:getAll', (e, instanceIds) => getAllGalleryItems(instanceIds));
ipcMain.handle('gallery:openFile', (e, filePath) => openGalleryFile(filePath));
ipcMain.handle('gallery:openFolder', (e, instanceId) => openGalleryFolder(instanceId));
ipcMain.handle('gallery:delete', (e, filePath) => deleteGalleryItem(filePath));
