const { contextBridge, ipcRenderer, webFrame } = require('electron');

// ---------------------------------------------------------------------------
// Adaptive UI scale: the layout is designed for ~1200x780. On maximized /
// fullscreen windows we scale the whole page proportionally so images, buttons
// and text keep their intended proportions instead of stretching.
// ---------------------------------------------------------------------------
const BASE_W = 1200;
const BASE_H = 780;
const MIN_SCALE = 1;
const MAX_SCALE = 1.9;
let appliedScale = 0;

function applyAdaptiveScale() {
  try {
    const current = webFrame.getZoomFactor() || 1;
    const isMax = Boolean(document.body && document.body.classList.contains('is-maximized'));
    const framePad = isMax ? 0 : 20;
    const physicalW = Math.max(320, window.innerWidth * current - framePad);
    const physicalH = Math.max(240, window.innerHeight * current - framePad);
    const raw = Math.min(physicalW / BASE_W, physicalH / BASE_H);
    const next = Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, raw)) * 20) / 20;
    if (next !== appliedScale) {
      appliedScale = next;
      webFrame.setZoomFactor(next);
    }
  } catch (_) { /* never break the launcher over scaling */ }
}

let scaleRaf = null;
window.addEventListener('resize', () => {
  if (scaleRaf) cancelAnimationFrame(scaleRaf);
  scaleRaf = requestAnimationFrame(applyAdaptiveScale);
});
window.addEventListener('DOMContentLoaded', applyAdaptiveScale);

const api = {
  // Window controls
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  maximizeWindow: () => ipcRenderer.send('window:maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  getWindowState: () => ipcRenderer.invoke('window:getState'),
  onWindowState: (callback) => {
    const listener = (_event, state) => {
      callback(state);
      requestAnimationFrame(applyAdaptiveScale);
    };
    ipcRenderer.on('window:state', listener);
    return () => ipcRenderer.removeListener('window:state', listener);
  },
  startWindowResize: (edge) => ipcRenderer.send('window:startResize', edge),
  stopWindowResize: () => ipcRenderer.send('window:stopResize'),

  // System Info
  getSystemInfo: () => ipcRenderer.invoke('system:getInfo'),

  // Auto Updater
  checkForUpdates: (opts) => ipcRenderer.invoke('updater:check', opts),
  downloadUpdate: (downloadUrl, assetName, expectedSize) =>
    ipcRenderer.invoke('updater:download', downloadUrl, assetName, expectedSize),
  cancelUpdateDownload: () => ipcRenderer.invoke('updater:cancel'),
  installUpdate: (filePath) => ipcRenderer.invoke('updater:install', filePath),
  openUpdateReleasePage: (url) => ipcRenderer.invoke('updater:openExternal', url),
  onUpdateProgress: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },

  // Config & Settings
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('config:save', cfg),

  // Accounts
  getAccounts: () => ipcRenderer.invoke('auth:getAccounts'),
  addOfflineAccount: (username) => ipcRenderer.invoke('auth:addOffline', username),
  loginEly: (username, password) => ipcRenderer.invoke('auth:loginEly', username, password),
  startElyOAuth: () => ipcRenderer.invoke('auth:startElyOAuth'),
  cancelElyOAuth: () => ipcRenderer.invoke('auth:cancelElyOAuth'),
  removeAccount: (accountId) => ipcRenderer.invoke('auth:remove', accountId),

  // Instances
  getInstances: () => ipcRenderer.invoke('instances:getAll'),
  createInstance: (data) => ipcRenderer.invoke('instances:create', data),
  deleteInstance: (id) => ipcRenderer.invoke('instances:delete', id),
  openInstanceFolder: (id) => ipcRenderer.invoke('instances:openFolder', id),
  getInstalledMods: (id) => ipcRenderer.invoke('instances:getMods', id),
  toggleMod: (id, fileName) => ipcRenderer.invoke('instances:toggleMod', id, fileName),

  // Mojang Versions
  getVersionsManifest: () => ipcRenderer.invoke('mojang:getManifest'),

  // Modrinth
  searchModrinth: (params) => ipcRenderer.invoke('modrinth:search', params),
  getModDetails: (projectId) => ipcRenderer.invoke('modrinth:getDetails', projectId),
  checkModDependencies: (instanceId, projectId, versionNumber) => ipcRenderer.invoke('modrinth:checkDependencies', instanceId, projectId, versionNumber),
  installMod: (instanceId, projectId, versionId) => ipcRenderer.invoke('modrinth:install', instanceId, projectId, versionId),
  getInstalledContent: (instanceId) => ipcRenderer.invoke('modrinth:installed', instanceId),

  // Skins & Ely.by
  getActiveSkin: (accountId) => ipcRenderer.invoke('skins:getActive', accountId),
  getAllAccountSkins: () => ipcRenderer.invoke('skins:getAll'),
  getSkinPresets: () => ipcRenderer.invoke('skins:getPresets'),
  fetchElySkin: (username) => ipcRenderer.invoke('skins:fetchEly', username),
  fetchMojangSkin: (username) => ipcRenderer.invoke('skins:fetchMojang', username),
  saveCustomSkin: (accountId, filePath, model) => ipcRenderer.invoke('skins:saveCustom', accountId, filePath, model),
  applySkin: (accountId, data) => ipcRenderer.invoke('skins:apply', accountId, data),
  selectSkinFile: () => ipcRenderer.invoke('dialog:selectSkinFile'),

  // Java
  getJavaInstallations: () => ipcRenderer.invoke('java:getInstalled'),
  selectJavaFile: () => ipcRenderer.invoke('dialog:selectJavaFile'),

  // Game Launch
  launchGame: (instanceId, accountId) => ipcRenderer.invoke('game:launch', instanceId, accountId),

  // Gallery
  getGalleryItems: (instanceIds) => ipcRenderer.invoke('gallery:getAll', instanceIds),
  openGalleryFile: (filePath) => ipcRenderer.invoke('gallery:openFile', filePath),
  openGalleryFolder: (instanceId) => ipcRenderer.invoke('gallery:openFolder', instanceId),
  deleteGalleryItem: (filePath) => ipcRenderer.invoke('gallery:delete', filePath),

  // Events & Logging
  onLog: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('game:log', listener);
    return () => ipcRenderer.removeListener('game:log', listener);
  },
  onProgress: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('game:progress', listener);
    return () => ipcRenderer.removeListener('game:progress', listener);
  },
  onGameReady: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('game:ready', listener);
    return () => ipcRenderer.removeListener('game:ready', listener);
  },
  onGameExit: (callback) => {
    const listener = (event, code) => callback(code);
    ipcRenderer.on('game:exit', listener);
    return () => ipcRenderer.removeListener('game:exit', listener);
  }
};

contextBridge.exposeInMainWorld('wipeAPI', api);
contextBridge.exposeInMainWorld('rogueAPI', api);
