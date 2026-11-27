// ======================================================================
// WIPE Launcher - renderer
// ======================================================================

const APP_VERSION = 'WIPE V11.1';

// Application State
let appState = {
  config: null,
  accounts: [],
  accountSkins: {},
  instances: [],
  activeInstance: null,
  activeAccount: null,
  currentTab: 'home',
  manifest: null,
  systemInfo: null,
};

let modalLoadedProject = null;
let modalLoadedVersions = [];
let lastModHits = new Map();
let installedContent = {}; // projectId -> { versionId, type, filename } for the active instance
let installedContentFor = null;
const installingProjects = new Set();

const api = window.wipeAPI || window.rogueAPI || {
  minimizeWindow: () => console.log('Minimize'),
  maximizeWindow: () => console.log('Maximize'),
  closeWindow: () => console.log('Close'),
  getSystemInfo: async () => ({
    username: 'Boss',
    hostname: 'DESKTOP-WIPE',
    platform: 'win32',
    totalMemGb: 16,
    freeMemGb: 8,
  }),
  getConfig: async () => ({
    activeAccountId: 'acc-1',
    activeInstanceId: 'Fabric 26.2',
    maxRamMb: 4096,
    customJavaPath: '',
    jvmFlags: '-XX:+UseG1GC',
    gameWidth: 1920,
    gameHeight: 1080,
    closeOnLaunch: false,
  }),
  saveConfig: async (cfg) => cfg,
  getAccounts: async () => [
    { id: 'acc-1', username: 'WipePlayer', uuid: '6bea6f9e-f1c6-364e-a0ce-b2cc95959dfb', type: 'offline' },
    { id: 'acc-2', username: 'Caledonian_', uuid: '1f0c3e9a-55b2-3c4d-9e61-0a7c2b1d8e44', type: 'offline' },
  ],
  addOfflineAccount: async (username) => ({
    id: 'acc-' + Date.now(),
    username,
    uuid: 'uuid-' + Math.random().toString(16).substring(2, 10),
    type: 'offline',
  }),
  removeAccount: async () => [],
  getInstances: async () => [
    { id: 'Fabric 26.2', name: 'Fabric 26.2', gameVersion: '26.2', loaderType: 'fabric', ramMb: 4096, description: 'Performance profile' },
    { id: 'PvP 1.8.9', name: 'PvP Pack', gameVersion: '1.8.9', loaderType: 'forge', ramMb: 3072 },
    { id: 'Survival 1.21.4', name: 'Survival', gameVersion: '1.21.4', loaderType: 'neoforge', ramMb: 6144 },
    { id: 'Vanilla 1.20.1', name: 'Vanilla', gameVersion: '1.20.1', loaderType: 'vanilla', ramMb: 2048 },
  ],
  createInstance: async (data) => ({ id: 'inst-' + Date.now(), ...data, ramMb: 4096 }),
  deleteInstance: async () => [],
  openInstanceFolder: async () => {},
  getVersionsManifest: async () => ({
    latest: { release: '26.2', snapshot: '25w08a' },
    versions: ['26.2', '1.21.4', '1.21.1', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9'].map((id) => ({ id, type: 'release' })),
  }),
  searchModrinth: async () => [
    { id: 'sodium', title: 'Sodium', description: 'Modern rendering engine that greatly improves frame rates and microstutter.', author: 'jellysquid3', downloads: 34000000, iconUrl: '', categories: ['optimization'] },
    { id: 'iris', title: 'Iris Shaders', description: 'Modern shaderpack support for Minecraft with unparalleled performance.', author: 'coderbot', downloads: 22000000, iconUrl: '', categories: ['decoration'] },
    { id: 'xaeros-minimap', title: "Xaero's Minimap", description: 'Clean, non-intrusive minimap with waypoints and cave mapping.', author: 'xaero96', downloads: 48000000, iconUrl: '', categories: ['utility'] },
  ],
  getModDetails: async () => ({
    project: { id: 'sodium', title: 'Sodium', description: 'Modern rendering engine', author: 'jellysquid3', downloads: 34000000 },
    versions: [{ id: 'v1', version_number: 'mc1.20.1-0.5.11', game_versions: ['1.20.1'], loaders: ['fabric'], files: [{ filename: 'sodium-0.5.11.jar' }] }],
  }),
  installMod: async () => ({ filename: 'mod.jar', versionNumber: '1.0.0', projectType: 'mod', compatible: true, dependencies: [], warnings: [] }),
  getInstalledContent: async () => ({}),
  selectJavaFile: async () => null,
  launchGame: async () => ({ success: true }),
  onLog: () => {},
  onProgress: () => {},
  onGameReady: () => {},
  onGameExit: () => {},
  checkForUpdates: async () => ({
    hasUpdate: false,
    currentVersion: '11.1.3',
    latestVersion: '11.1.3',
    tagName: 'v11.1.3',
    releaseName: 'WIPE V11.1',
    releaseNotes: '',
    releaseUrl: 'https://github.com/flyingenes/wipe-launcher/releases',
    isPortable: false,
    asset: null,
  }),
  downloadUpdate: async () => ({ filePath: '' }),
  cancelUpdateDownload: async () => false,
  installUpdate: async () => ({ launched: true }),
  openUpdateReleasePage: async () => {},
  onUpdateProgress: () => () => {},
};

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

const PRIMARY_ART = [
  'assets/hero_bg_peaks.jpg',
  'assets/hero_bg_taiga.jpg',
  'assets/hero_bg_3.jpg',
  'assets/splash_bg.jpg',
  'assets/hero_bg_bastion.jpg',
  'assets/bg.jpg',
];
const WARDEN_ART = 'assets/hero_bg_1.jpg';
const ALL_ART = PRIMARY_ART;
const WELCOME_ART = 'assets/splash_bg.jpg';
const FALLBACK_HEAD = 'assets/steve_face.png';

const LOADER_NAMES = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', vanilla: 'Vanilla' };

function loaderLabel(loader) {
  const key = (loader || 'vanilla').toLowerCase();
  return LOADER_NAMES[key] || key.charAt(0).toUpperCase() + key.slice(1);
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function preferredArtForInstance(inst) {
  if (!inst) return PRIMARY_ART[0];
  const ver = String(inst.gameVersion || '');
  if (ver.startsWith('1.19')) return WARDEN_ART;
  if (ver.startsWith('1.21') || ver.startsWith('26.')) return 'assets/hero_bg_peaks.jpg';
  if (ver.startsWith('1.20')) return 'assets/hero_bg_taiga.jpg';
  if (ver.startsWith('1.18') || ver.startsWith('1.17')) return 'assets/hero_bg_3.jpg';
  if (ver.startsWith('1.16')) return 'assets/hero_bg_bastion.jpg';
  if (ver.startsWith('1.8') || ver.startsWith('1.12')) return 'assets/splash_bg.jpg';
  return PRIMARY_ART[hashString(inst.id || inst.name || ver) % PRIMARY_ART.length];
}

let cachedArtMapKey = '';
let cachedArtMap = new Map();

function getInstanceArtMap() {
  const list = appState.instances || [];
  const key = list.map((i) => `${i.id}:${i.gameVersion || ''}`).join('|');
  if (key === cachedArtMapKey) return cachedArtMap;

  cachedArtMapKey = key;
  cachedArtMap = new Map();
  const used = new Set();

  for (const inst of list) {
    let pick = preferredArtForInstance(inst);
    if (used.has(pick) && used.size < ALL_ART.length) {
      const start = hashString(inst.id || inst.name) % ALL_ART.length;
      for (let step = 0; step < ALL_ART.length; step++) {
        const candidate = ALL_ART[(start + step) % ALL_ART.length];
        if (!used.has(candidate)) {
          pick = candidate;
          break;
        }
      }
    }
    used.add(pick);
    cachedArtMap.set(inst.id, pick);
  }
  return cachedArtMap;
}

function artFor(inst) {
  if (!inst) return PRIMARY_ART[0];
  const map = getInstanceArtMap();
  return map.get(inst.id) || preferredArtForInstance(inst);
}

const headCanvasCache = new Map();

function renderHeadFromSkinSync(img) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const k = Math.max(1, img.naturalWidth / 64);
  ctx.drawImage(img, 8 * k, 8 * k, 8 * k, 8 * k, 0, 0, 64, 64);
  ctx.drawImage(img, 40 * k, 8 * k, 8 * k, 8 * k, 0, 0, 64, 64);
  return c.toDataURL('image/png');
}

async function warmAccountHeadCache() {
  const skinEntries = Object.entries(appState.accountSkins || {});
  await Promise.all(skinEntries.map(([accId, info]) => new Promise((resolve) => {
    if (!info || !info.dataUrl) return resolve();
    const cacheKey = `${accId}:${info.skinUpdatedAt || info.dataUrl.slice(-32)}`;
    if (headCanvasCache.has(cacheKey)) return resolve();
    const img = new Image();
    img.onload = () => {
      try {
        headCanvasCache.set(cacheKey, renderHeadFromSkinSync(img));
      } catch (_) {}
      resolve();
    };
    img.onerror = () => resolve();
    img.src = info.dataUrl;
  })));
}

async function refreshAccountSkinsCache() {
  if (!api.getAllAccountSkins) return;
  try {
    appState.accountSkins = (await api.getAllAccountSkins()) || {};
    await warmAccountHeadCache();
  } catch (_) {}
}

function headUrl(usernameOrAccount, size = 64) {
  if (usernameOrAccount && typeof usernameOrAccount === 'object') {
    const acc = usernameOrAccount;
    const info = appState.accountSkins && appState.accountSkins[acc.id];
    if (info && info.dataUrl) {
      const cacheKey = `${acc.id}:${info.skinUpdatedAt || info.dataUrl.slice(-32)}`;
      const rendered = headCanvasCache.get(cacheKey);
      if (rendered) return rendered;
    }
    return `https://mc-heads.net/avatar/${encodeURIComponent(acc.username || 'Steve')}/${size}`;
  }
  return `https://mc-heads.net/avatar/${encodeURIComponent(usernameOrAccount || 'Steve')}/${size}`;
}

function instanceTitle(inst) {
  return `${inst.gameVersion} ${loaderLabel(inst.loaderType)}`;
}

const compactFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Swap broken remote avatars for the bundled face
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName === 'IMG' && el.dataset.head !== undefined && !el.src.endsWith(FALLBACK_HEAD)) {
    el.src = FALLBACK_HEAD;
  }
}, true);

// ----------------------------------------------------------------------
// Boot
// ----------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', async () => {
  hydrateIcons();
  setupWindowControls();
  setupNavigation();
  setupSettingsNav();
  setupLoaderFilter();
  setupSegmented();
  setupAccountMenu();
  setupParallax();
  setupDelegation();
  setupEventListeners();
  setupAutoUpdater();
  try {
    await loadInitialData();
  } finally {
    runWelcome();
  }
});

// ----------------------------------------------------------------------
// Welcome sequence
// ----------------------------------------------------------------------
const WELCOME_HOLD_MS = 3000;

function waitUntilVisible(timeout = 9000) {
  return new Promise((resolve) => {
    if (document.visibilityState === 'visible') return resolve();
    const done = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', done);
      resolve();
    };
    document.addEventListener('visibilitychange', done);
    setTimeout(resolve, timeout);
  });
}

function endWelcome(el, instant = false) {
  if (!el || el.dataset.state === 'leaving') return;
  el.dataset.state = 'leaving';
  document.body.classList.remove('is-welcome');
  if (instant) return el.remove();
  el.classList.add('leave');
  el.addEventListener('animationend', (e) => {
    if (e.target === el) el.remove();
  });
  setTimeout(() => el.isConnected && el.remove(), 1600);
}

async function runWelcome() {
  const el = $('welcome');
  if (!el) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || (appState.config && appState.config.showWelcome === false)) {
    return endWelcome(el, true);
  }

  const user = appState.activeAccount?.username || appState.systemInfo?.username || 'Player';
  $('welcomeHello').textContent = t('welcome.hello');
  $('welcomeName').textContent = user;
  const inst = appState.activeInstance;
  $('welcomeMeta').textContent = inst ? `${instanceTitle(inst)}  /  ${t('welcome.ready')}` : APP_VERSION;
  $('welcomeArt').style.backgroundImage = `url('${WELCOME_ART}')`;

  try {
    await document.fonts.ready;
  } catch (_) { /* ignore */ }
  await waitUntilVisible();
  await new Promise((r) => setTimeout(r, 140));

  el.classList.add('play');
  const timer = setTimeout(() => endWelcome(el), WELCOME_HOLD_MS);
  const skip = () => {
    clearTimeout(timer);
    endWelcome(el);
  };
  el.addEventListener('click', skip, { once: true });
  window.addEventListener('keydown', skip, { once: true });
}

function applyWindowMaximizedState(isMax) {
  document.body.classList.toggle('is-maximized', Boolean(isMax));
}

function setupWindowControls() {
  $('btnMinimize')?.addEventListener('click', () => api.minimizeWindow());
  $('btnMaximize')?.addEventListener('click', () => api.maximizeWindow());
  $('btnClose')?.addEventListener('click', () => api.closeWindow());

  const navbar = document.querySelector('.navbar');
  navbar?.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, a, input, select, .popover')) return;
    api.maximizeWindow();
  });

  if (api.getWindowState) {
    api.getWindowState().then((st) => applyWindowMaximizedState(st?.maximized)).catch(() => {});
  }
  if (api.onWindowState) {
    api.onWindowState((st) => applyWindowMaximizedState(st?.maximized));
  }

  if (api.startWindowResize && api.stopWindowResize) {
    let resizing = false;
    const stopResize = () => {
      if (!resizing) return;
      resizing = false;
      api.stopWindowResize();
    };
    document.querySelectorAll('[data-resize-edge]').forEach((grip) => {
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || document.body.classList.contains('is-maximized')) return;
        e.preventDefault();
        resizing = true;
        try {
          grip.setPointerCapture(e.pointerId);
        } catch (_) {}
        api.startWindowResize(grip.dataset.resizeEdge);
      });
      grip.addEventListener('pointerup', stopResize);
      grip.addEventListener('pointercancel', stopResize);
      grip.addEventListener('lostpointercapture', stopResize);
    });
    window.addEventListener('mouseup', stopResize);
    window.addEventListener('blur', stopResize);
  }
}

function setupNavigation() {
  document.querySelectorAll('.navbar [data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });
  window.addEventListener('resize', () => updateNavIndicator(appState.currentTab, true));
  requestAnimationFrame(() => updateNavIndicator(appState.currentTab, true));
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => updateNavIndicator(appState.currentTab, true)).catch(() => {});
  }
}

// ----------------------------------------------------------------------
// Backdrop art (crossfade + parallax)
// ----------------------------------------------------------------------
let backdropFront = 'A';
let currentBackdrop = null;

function setBackdrop(url) {
  if (!url || url === currentBackdrop) return;
  currentBackdrop = url;
  const next = backdropFront === 'A' ? $('backdropB') : $('backdropA');
  const prev = backdropFront === 'A' ? $('backdropA') : $('backdropB');
  const img = new Image();
  img.onload = () => {
    next.style.backgroundImage = `url('${url}')`;
    next.classList.add('is-shown');
    prev.classList.remove('is-shown');
    backdropFront = backdropFront === 'A' ? 'B' : 'A';
  };
  img.src = url;
}

function setupParallax() {
  const layers = [$('backdropA'), $('backdropB')];
  let tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
  const STRENGTH = 14; // px

  const tick = () => {
    cx += (tx - cx) * 0.08;
    cy += (ty - cy) * 0.08;
    layers.forEach((l) => {
      l.style.setProperty('--px', `${(-cx * STRENGTH).toFixed(2)}px`);
      l.style.setProperty('--py', `${(-cy * STRENGTH).toFixed(2)}px`);
    });
    raf = Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001 ? requestAnimationFrame(tick) : null;
  };

  window.addEventListener('mousemove', (e) => {
    if (appState.currentTab !== 'home') return;
    tx = (e.clientX / window.innerWidth) * 2 - 1;
    ty = (e.clientY / window.innerHeight) * 2 - 1;
    if (!raf) raf = requestAnimationFrame(tick);
  });
}

// ----------------------------------------------------------------------
// Theme
// ----------------------------------------------------------------------
window.selectTheme = (themeName) => {
  applyTheme(themeName);
  if (appState.config) {
    appState.config.theme = themeName;
    api.saveConfig(appState.config);
  }
};

function applyTheme(themeName) {
  const isLight = themeName === 'light';
  document.body.classList.toggle('theme-light', isLight);
  $('themeOptDark')?.classList.toggle('active', !isLight);
  $('themeOptLight')?.classList.toggle('active', isLight);
}

// ----------------------------------------------------------------------
// Tabs (Fluid Gliding Navbar Indicator & Directional Spatial Views)
// ----------------------------------------------------------------------
const TAB_SEQUENCE = ['home', 'instances', 'mods', 'skins', 'console', 'settings'];
let navGlideTimer = null;
const viewCleanupTimers = new WeakMap();

function updateNavIndicator(tabId = appState.currentTab, instant = false) {
  const indicator = $('navIndicator');
  const navCenter = $('navbarCenter');
  if (!indicator || !navCenter) return;

  const targetBtn = navCenter.querySelector(`.nav-link[data-tab="${tabId}"]`);
  if (!targetBtn) {
    indicator.classList.remove('is-visible', 'is-gliding');
    return;
  }

  const x = targetBtn.offsetLeft;
  const w = targetBtn.offsetWidth;
  if (w <= 0) return;

  if (instant) {
    const prevTransition = indicator.style.transition;
    indicator.style.transition = 'none';
    indicator.style.width = `${w}px`;
    indicator.style.transform = `translate3d(${x}px, 0, 0)`;
    indicator.classList.add('is-visible');
    void indicator.offsetWidth;
    indicator.style.transition = prevTransition;
    return;
  }

  indicator.style.width = `${w}px`;
  indicator.style.transform = `translate3d(${x}px, 0, 0)`;
  indicator.classList.add('is-visible', 'is-gliding');
  clearTimeout(navGlideTimer);
  navGlideTimer = setTimeout(() => {
    indicator.classList.remove('is-gliding');
  }, 420);
}

window.switchTab = (tabId) => {
  let jumpToAccounts = false;
  if (tabId === 'play') tabId = 'home';
  if (tabId === 'accounts') {
    tabId = 'settings';
    jumpToAccounts = true;
  }

  const prevTab = appState.currentTab;
  if (prevTab === tabId) {
    closeAccountMenu();
    if (jumpToAccounts) showSettingsPanel('accounts');
    updateNavIndicator(tabId);
    return;
  }

  const prevIdx = TAB_SEQUENCE.indexOf(prevTab);
  const nextIdx = TAB_SEQUENCE.indexOf(tabId);
  const dir = prevIdx === -1 || nextIdx === -1 || nextIdx >= prevIdx ? 1 : -1;

  appState.currentTab = tabId;
  $('app').dataset.tab = tabId;
  closeAccountMenu();

  document.querySelectorAll('.navbar [data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
  updateNavIndicator(tabId, false);

  if (jumpToAccounts) {
    showSettingsPanel('accounts', true);
  }

  const prevView = $(`view-${prevTab}`);
  const nextView = $(`view-${tabId}`);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || !nextView) {
    document.querySelectorAll('.view').forEach((view) => {
      view.classList.remove('is-leaving', 'is-prep-enter', 'is-entering');
      view.classList.toggle('active', view.id === `view-${tabId}`);
    });
  } else {
    // Clean up any other stale views
    document.querySelectorAll('.view').forEach((view) => {
      if (view !== prevView && view !== nextView) {
        clearTimeout(viewCleanupTimers.get(view));
        view.classList.remove('active', 'is-leaving', 'is-prep-enter', 'is-entering');
      }
    });

    if (prevView && prevView !== nextView) {
      clearTimeout(viewCleanupTimers.get(prevView));
      prevView.style.setProperty('--leave-x', `${-dir * 26}px`);
      prevView.classList.remove('active', 'is-prep-enter', 'is-entering');
      prevView.classList.add('is-leaving');
      viewCleanupTimers.set(
        prevView,
        setTimeout(() => {
          prevView.classList.remove('is-leaving');
        }, 280)
      );
    }

    clearTimeout(viewCleanupTimers.get(nextView));
    nextView.style.setProperty('--enter-x', `${dir * 30}px`);
    nextView.classList.remove('is-leaving', 'active', 'is-entering');
    nextView.classList.add('is-prep-enter');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (appState.currentTab !== tabId) return;
        nextView.classList.remove('is-prep-enter');
        nextView.classList.add('active', 'is-entering');
        viewCleanupTimers.set(
          nextView,
          setTimeout(() => {
            nextView.classList.remove('is-entering');
          }, 560)
        );
      });
    });
  }

  if (tabId === 'mods') {
    syncModCenterFiltersWithActiveInstance();
    refreshInstalledContent();
    performModSearch();
  } else if (tabId === 'skins') {
    loadSkinManagerView();
  }
};

// ----------------------------------------------------------------------
// Settings sidebar
// ----------------------------------------------------------------------
const SETTINGS_PANELS = {
  appearance: ['settings.navAppearance', 'settings.appearanceDesc'],
  preferences: ['settings.navPreferences', 'settings.preferencesDesc'],
  java: ['settings.navJava', 'settings.javaDesc'],
  display: ['settings.navDisplay', 'settings.displayDesc'],
  accounts: ['settings.navAccounts', 'settings.accountsDesc'],
};
const SETTINGS_PANEL_ORDER = ['appearance', 'preferences', 'java', 'display', 'accounts'];
let currentSettingsPanel = 'appearance';
let settingsPanelTimer = null;

function setupSettingsNav() {
  document.querySelectorAll('.settings-nav .side-item').forEach((item) => {
    item.addEventListener('click', () => showSettingsPanel(item.dataset.panel));
  });
}

function showSettingsPanel(panel, instant = false) {
  if (!SETTINGS_PANELS[panel]) panel = 'appearance';
  const prevPanelName = currentSettingsPanel;
  const changed = prevPanelName !== panel;
  currentSettingsPanel = panel;

  document.querySelectorAll('.settings-nav .side-item').forEach((i) => i.classList.toggle('active', i.dataset.panel === panel));

  const prevIdx = SETTINGS_PANEL_ORDER.indexOf(prevPanelName);
  const nextIdx = SETTINGS_PANEL_ORDER.indexOf(panel);
  const dirY = nextIdx >= prevIdx ? '12px' : '-12px';

  clearTimeout(settingsPanelTimer);
  document.querySelectorAll('.settings-panel').forEach((p) => {
    const isTarget = p.dataset.panel === panel;
    const wasActive = p.classList.contains('active');
    p.style.setProperty('--panel-dir-y', dirY);

    if (isTarget) {
      p.classList.remove('is-leaving');
      p.classList.add('active');
    } else if (wasActive && changed && !instant) {
      p.classList.remove('active');
      p.classList.add('is-leaving');
    } else {
      p.classList.remove('active', 'is-leaving');
    }
  });

  if (changed && !instant) {
    const head = document.querySelector('.settings-body > .page-head');
    if (head) {
      head.classList.add('is-swapping');
      setTimeout(() => head.classList.remove('is-swapping'), 150);
    }
    settingsPanelTimer = setTimeout(() => {
      document.querySelectorAll('.settings-panel.is-leaving').forEach((p) => p.classList.remove('is-leaving'));
    }, 220);
  }

  const [titleKey, descKey] = SETTINGS_PANELS[panel];
  const title = $('settingsPanelTitle');
  const desc = $('settingsPanelDesc');
  title.setAttribute('data-i18n', titleKey);
  desc.setAttribute('data-i18n', descKey);
  title.textContent = t(titleKey);
  desc.textContent = t(descKey);
  // Accounts are saved instantly; the save button only applies to form panels
  $('btnSaveSettings').style.visibility = panel === 'accounts' || panel === 'appearance' ? 'hidden' : 'visible';
}

// ----------------------------------------------------------------------
// Browse filters: loader list + create-modal segmented control
// ----------------------------------------------------------------------
function setupLoaderFilter() {
  document.querySelectorAll('#loaderFilterList .side-item').forEach((item) => {
    item.addEventListener('click', () => {
      setLoaderFilter(item.dataset.value);
      performModSearch();
    });
  });
  document.querySelectorAll('#projectTypeList .side-item').forEach((item) => {
    item.addEventListener('click', () => {
      if (getProjectType() === item.dataset.value) return;
      setProjectType(item.dataset.value);
      performModSearch();
    });
  });
  document.querySelectorAll('#browseContentSegmented .segmented__opt').forEach((opt) => {
    opt.addEventListener('click', () => {
      const val = opt.dataset.type || 'mod';
      if (getProjectType() === val) return;
      setProjectType(val);
      performModSearch();
    });
  });
}

function setLoaderFilter(value) {
  const input = $('filterModLoader');
  if (input) input.value = value || '';
  document.querySelectorAll('#loaderFilterList .side-item').forEach((i) => i.classList.toggle('active', i.dataset.value === (value || '')));
}

const PROJECT_TYPE_PH = { mod: 'mods.searchPh', resourcepack: 'mods.searchPhResourcepacks', shader: 'mods.searchPhShaders' };

function getProjectType() {
  return $('filterProjectType')?.value || 'mod';
}

function setProjectType(type) {
  if (!PROJECT_TYPE_PH[type]) type = 'mod';
  $('filterProjectType').value = type;
  document.querySelectorAll('#projectTypeList .side-item').forEach((i) => i.classList.toggle('active', i.dataset.value === type));
  document.querySelectorAll('#browseContentSegmented .segmented__opt').forEach((i) => i.classList.toggle('active', i.dataset.type === type));
  const group = $('loaderFilterGroup');
  if (group) group.hidden = type !== 'mod';
  const input = $('modSearchInput');
  if (input) {
    input.setAttribute('data-i18n-ph', PROJECT_TYPE_PH[type]);
    input.placeholder = t(PROJECT_TYPE_PH[type]);
  }
}

function setupSegmented() {
  document.querySelectorAll('#loaderSegmented .segmented__opt').forEach((opt) => {
    opt.addEventListener('click', () => {
      $('selectLoader').value = opt.dataset.value;
      document.querySelectorAll('#loaderSegmented .segmented__opt').forEach((o) => o.classList.toggle('active', o === opt));
    });
  });
}

// ----------------------------------------------------------------------
// Account popover
// ----------------------------------------------------------------------
function setupAccountMenu() {
  const btn = $('btnAccountMenu');
  const menu = $('accountMenu');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menu.classList.contains('open')) return closeAccountMenu();
    const frame = $('windowFrame') || document.documentElement;
    const fr = frame.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    menu.style.right = `${Math.max(12, fr.right - r.right)}px`;
    menu.classList.add('open');
    btn.classList.add('open');
  });
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target)) closeAccountMenu();
  });
}

function closeAccountMenu() {
  $('accountMenu')?.classList.remove('open');
  $('btnAccountMenu')?.classList.remove('open');
}

// ----------------------------------------------------------------------
// Data
// ----------------------------------------------------------------------
async function loadInitialData() {
  try {
    const [config, accounts, instances, manifest, systemInfo, accountSkins] = await Promise.all([
      api.getConfig(),
      api.getAccounts(),
      api.getInstances(),
      api.getVersionsManifest().catch(() => null),
      api.getSystemInfo().catch(() => null),
      api.getAllAccountSkins ? api.getAllAccountSkins().catch(() => ({})) : Promise.resolve({}),
    ]);

    appState.config = config;
    appState.accounts = accounts;
    appState.accountSkins = accountSkins || {};
    appState.instances = instances;
    appState.manifest = manifest;
    appState.systemInfo = systemInfo;

    await warmAccountHeadCache();

    appState.activeAccount = accounts.find((a) => a.id === config.activeAccountId) || accounts[0];
    appState.activeInstance = instances.find((i) => i.id === config.activeInstanceId) || instances[0];

    applyTheme(config.theme || 'dark');
    setLanguage(config.language || 'en');
    requestAnimationFrame(() => updateNavIndicator(appState.currentTab, true));
    renderHomeUI();
    populateVersionDropdown(manifest);
    renderHeroUI();
    renderInstances();
    renderAccounts();
    loadSettingsUI();
    showSettingsPanel('appearance', true);

    if (config.autoUpdate !== false) {
      setTimeout(async () => {
        const ok = await runAutoUpdateCheck({ silentIfCurrent: true });
        if (!ok) {
          setTimeout(() => {
            if (appState.config?.autoUpdate !== false && !pendingUpdateInfo && !isDownloadingUpdate) {
              runAutoUpdateCheck({ silentIfCurrent: true });
            }
          }, 20000);
        }
      }, 2400);
      // Keep checking while the launcher stays open, so new fixes show up without a restart.
      setInterval(() => {
        if (appState.config?.autoUpdate !== false && !pendingUpdateInfo && !isDownloadingUpdate) {
          runAutoUpdateCheck({ silentIfCurrent: true });
        }
      }, 15 * 60 * 1000);
    }
  } catch (err) {
    console.error('Error loading initial data:', err);
  }
}

function renderHomeUI() {
  const user = appState.systemInfo ? appState.systemInfo.username : 'Boss';
  const greetingEl = $('homeGreetingTitle');
  const greetingKeys = ['home.greeting1', 'home.greeting2', 'home.greeting3'];
  const chosenKey = greetingKeys[Math.floor(Math.random() * greetingKeys.length)];
  if (greetingEl) {
    greetingEl.innerHTML = escapeHtml(t(chosenKey)).replace('{user}', `<span class="greeting-highlight" id="homePcUsername">${escapeHtml(user)}</span>`);
  }

  if (appState.systemInfo) {
    $('homeSystemHost').innerText = appState.systemInfo.hostname;
    $('homeSystemMem').innerText = `${appState.systemInfo.totalMemGb} GB RAM`;
  }
  $('homeAppVersion').innerText = APP_VERSION;
}

function populateVersionDropdown(manifest) {
  const selectInst = $('selectMcVersion');
  const selectModFilter = $('filterModVersion');
  const showSnapshots = appState.config && !!appState.config.showSnapshots;

  let versionsList = [];
  if (manifest && manifest.versions) {
    versionsList = manifest.versions
      .filter((v) => (showSnapshots ? v.type === 'release' || v.type === 'snapshot' : v.type === 'release'))
      .slice(0, showSnapshots ? 90 : 60)
      .map((v) => v.id);
  } else {
    versionsList = ['26.2', '1.21.4', '1.21.1', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9'];
  }

  if (selectInst) {
    selectInst.innerHTML = versionsList.map((v) => {
      const isLatest = manifest && manifest.latest && manifest.latest.release === v;
      return `<option value="${escapeHtml(v)}">${escapeHtml(v)}${isLatest ? '  (latest)' : ''}</option>`;
    }).join('');
  }

  if (selectModFilter) {
    const currentVal = selectModFilter.value;
    selectModFilter.innerHTML = `<option value="" data-i18n="mods.allVersions">${t('mods.allVersions')}</option>` +
      versionsList.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    if (currentVal && versionsList.includes(currentVal)) {
      selectModFilter.value = currentVal;
    } else if (appState.activeInstance) {
      selectModFilter.value = appState.activeInstance.gameVersion;
    }
  }

  syncModCenterFiltersWithActiveInstance();
}

let browseSyncedInstanceId = null;

function syncModCenterFiltersWithActiveInstance() {
  const inst = appState.activeInstance;
  if (!inst) return;
  const changed = browseSyncedInstanceId !== inst.id;
  browseSyncedInstanceId = inst.id;

  const selectModVer = $('filterModVersion');
  if (selectModVer && (changed || !selectModVer.value)) {
    if (inst.gameVersion && !Array.from(selectModVer.options).some((o) => o.value === inst.gameVersion)) {
      selectModVer.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(inst.gameVersion)}">${escapeHtml(inst.gameVersion)}</option>`);
    }
    selectModVer.value = inst.gameVersion || '';
  }
  const ldr = (inst.loaderType || '').toLowerCase();
  if (changed || !$('filterModLoader').value) {
    setLoaderFilter(ldr && ldr !== 'vanilla' ? ldr : '');
  }
  if (changed) {
    installedContent = {};
    installedContentFor = null;
  }
}

async function refreshInstalledContent() {
  const inst = appState.activeInstance;
  if (!inst || !api.getInstalledContent) return;
  try {
    const data = await api.getInstalledContent(inst.id);
    if (appState.activeInstance && appState.activeInstance.id === inst.id) {
      installedContent = data || {};
      installedContentFor = inst.id;
      updateInstallButtons();
    }
  } catch (e) {
    console.warn('Could not read installed content:', e);
  }
}

function installButtonHtml(projectId, compact = true) {
  const busy = installingProjects.has(projectId);
  const done = installedContentFor === appState.activeInstance?.id && installedContent[projectId];
  const size = compact ? ' btn-sm' : '';
  if (busy) {
    return `<button class="btn btn-primary${size} is-busy" data-install-mod="${escapeHtml(projectId)}" disabled>${icon('loading-02')}<span>${t('mods.installing')}</span></button>`;
  }
  if (done) {
    return `<button class="btn btn-ghost${size} is-installed" data-install-mod="${escapeHtml(projectId)}" title="${escapeHtml(t('mods.reinstallHint'))}">${icon('check')}<span>${t('mods.installed')}</span></button>`;
  }
  return `<button class="btn btn-primary${size}" data-install-mod="${escapeHtml(projectId)}">${icon('download-01')}<span>${t('mods.install')}</span></button>`;
}

function updateInstallButtons() {
  document.querySelectorAll('#modsListContainer [data-install-mod]').forEach((btn) => {
    btn.outerHTML = installButtonHtml(btn.dataset.installMod);
  });
}

// ----------------------------------------------------------------------
// Hero + browse target
// ----------------------------------------------------------------------
let lastHeroInstanceId = null;

function renderHeroUI() {
  const inst = appState.activeInstance;
  const acc = appState.activeAccount;

  if (inst) {
    $('heroInstanceTitle').innerText = instanceTitle(inst);
    $('heroInstanceDesc').innerText = inst.name !== instanceTitle(inst) ? inst.name : (inst.description || `Minecraft ${inst.gameVersion}`);
    $('heroMeta').innerHTML = `
      <span class="chip"><span class="loader-mark" data-loader="${escapeHtml((inst.loaderType || 'vanilla').toLowerCase())}">${escapeHtml(loaderLabel(inst.loaderType).slice(0, 2))}</span>${escapeHtml(loaderLabel(inst.loaderType))}</span>
      <span class="chip">${icon('cpu-chip-01')}${inst.ramMb || appState.config?.maxRamMb || 4096} MB</span>
      ${acc ? `<span class="chip">${icon('user-01')}${escapeHtml(acc.username)}</span>` : ''}
    `;
    setBackdrop(artFor(inst));

    if (lastHeroInstanceId && lastHeroInstanceId !== inst.id) {
      const hero = document.querySelector('.hero');
      hero.classList.remove('swap');
      void hero.offsetWidth;
      hero.classList.add('swap');
    }
    lastHeroInstanceId = inst.id;

    $('browseTargetName').innerText = inst.name;
    $('browseTargetMeta').innerText = instanceTitle(inst);
  } else {
    $('heroInstanceTitle').innerText = t('home.noVersions');
    $('heroInstanceDesc').innerText = t('home.noVersionsSub');
    $('heroMeta').innerHTML = '';
    setBackdrop(PRIMARY_ART[0]);
  }

  if (acc) {
    const nav = $('navAvatar');
    nav.dataset.head = '';
    nav.src = headUrl(acc, 48);
  }
}

// ----------------------------------------------------------------------
// Instances
// ----------------------------------------------------------------------
function renderInstances() {
  const quickRow = $('quickInstancesGrid');
  const mainGrid = $('instancesListGrid');
  const active = appState.activeInstance;

  // Home row: active first, then the rest, capped like OneClient's recents
  const ordered = [...appState.instances].sort((a, b) => (active && b.id === active.id) - (active && a.id === active.id));
  const quick = ordered.slice(0, 4);

  if (quickRow) {
    quickRow.innerHTML = quick.map((inst) => `
      <button class="vcard ${active && active.id === inst.id ? 'active' : ''}" data-select-instance="${escapeHtml(inst.id)}">
        <div class="vcard__art" style="background-image:url('${artFor(inst)}')"></div>
        <div class="vcard__body">
          <div class="vcard__title">${escapeHtml(instanceTitle(inst))}</div>
          <div class="vcard__sub">${escapeHtml(inst.name)}</div>
        </div>
      </button>
    `).join('') + `
      <button class="vcard vcard--more" onclick="switchTab('instances')">
        ${icon('grid-01')}
        <span>${t('home.allVersions')}</span>
      </button>`;
  }

  if (mainGrid) {
    const canDelete = appState.instances.length > 1;
    mainGrid.innerHTML = appState.instances.map((inst) => {
      const isActive = active && active.id === inst.id;
      const ldr = (inst.loaderType || 'vanilla').toLowerCase();
      return `
        <div class="icard ${isActive ? 'active' : ''}" data-select-instance="${escapeHtml(inst.id)}">
          <div class="icard__art" style="background-image:url('${artFor(inst)}')">
            ${isActive ? `<span class="chip chip--brand">${icon('check')}${t('instances.selected')}</span>` : ''}
          </div>
          <div class="icard__body">
            <div class="icard__title">${escapeHtml(instanceTitle(inst))}</div>
            <div class="icard__name">${escapeHtml(inst.name)}</div>
            <div class="icard__chips">
              <span class="chip"><span class="loader-mark" data-loader="${escapeHtml(ldr)}">${escapeHtml(loaderLabel(ldr).slice(0, 2))}</span>${escapeHtml(loaderLabel(ldr))}</span>
              <span class="chip">${icon('cpu-chip-01')}${inst.ramMb || 4096} MB</span>
            </div>
          </div>
          <div class="icard__foot">
            <button class="btn btn-primary btn-sm" data-play-instance="${escapeHtml(inst.id)}">${icon('play')}<span>${t('game.launch')}</span></button>
            <div class="icard__foot-actions">
              <button class="btn btn-ghost btn-sm btn-icon" data-folder-instance="${escapeHtml(inst.id)}" title="${escapeHtml(t('instances.folder'))}">${icon('folder')}</button>
              ${canDelete ? `<button class="btn btn-ghost btn-danger btn-sm btn-icon" data-delete-instance="${escapeHtml(inst.id)}" title="${escapeHtml(t('instances.delete'))}">${icon('trash-01')}</button>` : ''}
            </div>
          </div>
        </div>`;
    }).join('') + `
      <button class="icard icard--new" onclick="openNewInstanceModal()">
        ${icon('plus')}
        <span>${t('instances.create')}</span>
      </button>`;
  }
}

window.selectInstance = (id, silent = false) => {
  const found = appState.instances.find((i) => i.id === id);
  if (!found) return;
  const changed = !appState.activeInstance || appState.activeInstance.id !== id;
  appState.activeInstance = found;
  appState.config.activeInstanceId = id;
  api.saveConfig(appState.config);
  renderHeroUI();
  renderInstances();

  const selectModVer = $('filterModVersion');
  if (selectModVer) selectModVer.value = found.gameVersion;
  setLoaderFilter(found.loaderType !== 'vanilla' ? found.loaderType : '');

  if (changed && !silent) showToast(`${found.name}`, 'check');
};

window.openInstanceFolder = async (id) => {
  await api.openInstanceFolder(id);
  showToast('Opened instance folder', 'folder');
};

window.deleteInstance = async (id) => {
  if (appState.instances.length <= 1) {
    showToast('Cannot delete the last remaining instance.', 'alert-triangle');
    return;
  }
  appState.instances = await api.deleteInstance(id);
  if (appState.activeInstance && appState.activeInstance.id === id) {
    appState.activeInstance = appState.instances[0];
    appState.config.activeInstanceId = appState.instances[0].id;
    api.saveConfig(appState.config);
  }
  renderHeroUI();
  renderInstances();
  showToast('Instance deleted', 'trash-01');
};

// ----------------------------------------------------------------------
// Accounts (settings list + navbar popover)
// ----------------------------------------------------------------------
function renderAccounts() {
  const container = $('accountsListContainer');
  const active = appState.activeAccount;
  const canRemove = appState.accounts.length > 1;

  if (container) {
    container.innerHTML = appState.accounts.map((acc) => {
      const isActive = active && active.id === acc.id;
      return `
        <div class="account-row ${isActive ? 'active' : ''}">
          <img src="${headUrl(acc)}" data-head alt="" class="account-row__avatar" />
          <div class="account-row__text">
            <div class="account-row__name">
              <span>${escapeHtml(acc.username)}</span>
              ${acc.type === 'ely' ? `<span class="chip">Ely.by</span>` : ''}
              ${isActive ? `<span class="chip chip--brand">${t('accounts.activePlayer')}</span>` : ''}
            </div>
            <div class="account-row__uuid">${escapeHtml(acc.uuid)}</div>
          </div>
          <div class="account-row__actions">
            ${!isActive ? `<button class="btn btn-secondary btn-sm" data-select-account="${escapeHtml(acc.id)}">${t('accounts.selectPlayer')}</button>` : ''}
            ${canRemove ? `<button class="btn btn-ghost btn-danger btn-sm btn-icon" data-remove-account="${escapeHtml(acc.id)}" title="${escapeHtml(t('accounts.remove'))}">${icon('trash-01')}</button>` : ''}
          </div>
        </div>`;
    }).join('');
  }

  const current = $('accountMenuCurrent');
  const list = $('accountMenuList');
  if (current && active) {
    current.innerHTML = `
      <img src="${headUrl(active)}" data-head alt="" />
      <div>
        <div class="popover__current-name">${escapeHtml(active.username)}</div>
        <div class="popover__current-type">${active.type === 'ely' ? 'Ely.by Account' : t('accounts.cracked')}</div>
      </div>`;
  }
  if (list) {
    list.innerHTML = appState.accounts
      .filter((a) => !active || a.id !== active.id)
      .map((acc) => `
        <button class="popover__item" data-select-account="${escapeHtml(acc.id)}">
          <img src="${headUrl(acc, 32)}" data-head alt="" />
          <span>${escapeHtml(acc.username)}</span>
        </button>`).join('');
  }
}

window.selectAccount = (id) => {
  const found = appState.accounts.find((a) => a.id === id);
  if (found) {
    appState.activeAccount = found;
    appState.config.activeAccountId = id;
    api.saveConfig(appState.config);
    renderHeroUI();
    renderAccounts();
    if (appState.currentTab === 'skins') {
      loadSkinManagerView();
    }
    closeAccountMenu();
    showToast(`Active player: ${found.username}`, 'user-01');
  }
};

window.removeAccount = async (id) => {
  if (appState.accounts.length <= 1) {
    showToast('Cannot delete the only player account.', 'alert-triangle');
    return;
  }
  appState.accounts = await api.removeAccount(id);
  if (appState.activeAccount && appState.activeAccount.id === id) {
    appState.activeAccount = appState.accounts[0];
    appState.config.activeAccountId = appState.accounts[0].id;
    api.saveConfig(appState.config);
  }
  renderHeroUI();
  renderAccounts();
  showToast('Account removed', 'trash-01');
};

async function addAccount(username) {
  if (!username || username.length < 3) {
    showToast('Username must be 3 to 16 characters.', 'alert-triangle');
    return false;
  }
  try {
    const newAcc = await api.addOfflineAccount(username);
    appState.accounts = await api.getAccounts();
    if (!appState.accounts.find((a) => a.id === newAcc.id)) appState.accounts.push(newAcc);
    appState.activeAccount = newAcc;
    appState.config.activeAccountId = newAcc.id;
    await api.saveConfig(appState.config);
    renderHeroUI();
    renderAccounts();
    showToast(`Active player: ${username}`, 'user-01');
    return true;
  } catch (e) {
    showToast(`Error: ${e.message}`, 'alert-triangle');
    return false;
  }
}

async function loginElyAccountUI(usernameOrEmail, password) {
  if (!usernameOrEmail || !usernameOrEmail.trim()) {
    showToast('Please enter your Ely.by username or email.', 'alert-triangle');
    $('inputElyAuthLogin')?.focus();
    return false;
  }
  if (!password) {
    showToast('Please enter your Ely.by password.', 'alert-triangle');
    $('inputElyAuthPassword')?.focus();
    return false;
  }

  const btn = $('btnSubmitAddAccount');
  btn?.classList.add('is-busy');
  try {
    const acc = await api.loginEly(usernameOrEmail.trim(), password);
    appState.accounts = await api.getAccounts();
    if (!appState.accounts.find((a) => a.id === acc.id)) appState.accounts.push(acc);
    appState.activeAccount = acc;
    appState.config.activeAccountId = acc.id;
    await api.saveConfig(appState.config);

    // Auto-sync their official skin from Ely.by
    try {
      const skinRes = await api.fetchElySkin(acc.username);
      if (skinRes && skinRes.skinUrl) {
        await api.applySkin(acc.id, {
          source: 'ely',
          username: acc.username,
          model: skinRes.model || 'classic',
          dataUrl: skinRes.skinUrl,
          capeUrl: skinRes.capeUrl || null,
        });
        acc.skinSource = 'ely';
        acc.skinModel = skinRes.model || 'classic';
        acc.elyEnabled = true;
      }
    } catch (_) {}

    await refreshAccountSkinsCache();
    renderHeroUI();
    renderAccounts();
    loadSkinManagerView();
    showToast(`Logged in to Ely.by as ${acc.username}!`, 'check');
    return true;
  } catch (err) {
    showToast(`Ely.by: ${err.message}`, 'alert-triangle');
    return false;
  } finally {
    btn?.classList.remove('is-busy');
  }
}

// ----------------------------------------------------------------------
// Skin Manager & 2D Paperdoll Canvas
// ----------------------------------------------------------------------
const skinState = {
  loadedAccountId: null,
  previewDataUrl: null,
  previewModel: 'classic', // 'classic' or 'slim'
  previewSource: 'default',
  previewUsername: '',
  activePresetId: null,
  hasCape: false,
  capeUrl: null,
  isBack: false,
  cachedImg: null,
  cachedCapeImg: null,
  presets: [],
};

/**
 * 2D Canvas Minecraft Paperdoll Renderer.
 * Supports:
 * - Standard (64x64, 64x32) and HD (128x128, 256x256, 512x512, 1024x1024) textures
 * - Front and Back perspectives
 * - Classic (4px) and Slim/Alex (3px) models
 * - Base skin layer + outer overlay layer with alpha transparency
 * - Cloak/cape rendering on back perspective
 */
function renderSkinPaperdoll(canvas, skinImg, options = {}) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!skinImg || !skinImg.complete || !skinImg.naturalWidth) return;

  const { isBack = false, model = 'classic', hasCape = false, capeImg = null } = options;
  ctx.imageSmoothingEnabled = false;

  const isSlim = model === 'slim';
  const armW = isSlim ? 3 : 4;
  const K = Math.max(1, skinImg.naturalWidth / 64);
  const isLegacy = skinImg.naturalHeight === Math.floor(skinImg.naturalWidth / 2);

  // Pixel scaling: 1 texel = 3 canvas pixels for 64x128 stage
  // If canvas is mini preset preview (32x64), scale is 1.5
  const S = canvas.width < 50 ? 1.5 : 3;
  const totalW = (armW * 2 + 8) * S;
  const originX = Math.round((canvas.width - totalW) / 2);
  const originY = canvas.height < 80 ? 4 : 12;

  // Soft contact shadow under the feet
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(canvas.width / 2, originY + (8 + 12 + 12) * S + (S > 2 ? 4 : 2), (totalW / 2) + 2, S > 2 ? 4 : 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const drawPart = (sx, sy, sw, sh, dx, dy, dw, dh, flip = false) => {
    ctx.save();
    if (flip) {
      ctx.translate(dx + dw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(skinImg, sx * K, sy * K, sw * K, sh * K, 0, 0, dw, dh);
    } else {
      ctx.drawImage(skinImg, sx * K, sy * K, sw * K, sh * K, dx, dy, dw, dh);
    }
    ctx.restore();
  };

  const headX = Math.round((canvas.width - 8 * S) / 2);
  const headY = originY;
  const torsoX = headX;
  const torsoY = headY + 8 * S;

  const arm1X = originX;
  const arm2X = torsoX + 8 * S;
  const armsY = torsoY;

  const leg1X = torsoX;
  const leg2X = torsoX + 4 * S;
  const legsY = torsoY + 12 * S;

  if (!isBack) {
    // === FRONT PERSPECTIVE ===
    // Base Layers
    drawPart(4, 20, 4, 12, leg1X, legsY, 4 * S, 12 * S); // Right leg
    if (isLegacy) {
      drawPart(4, 20, 4, 12, leg2X, legsY, 4 * S, 12 * S, true); // Left leg (legacy mirror)
    } else {
      drawPart(20, 52, 4, 12, leg2X, legsY, 4 * S, 12 * S); // Left leg
    }
    drawPart(20, 20, 8, 12, torsoX, torsoY, 8 * S, 12 * S); // Torso
    drawPart(44, 20, armW, 12, arm1X, armsY, armW * S, 12 * S); // Right arm
    if (isLegacy) {
      drawPart(44, 20, armW, 12, arm2X, armsY, armW * S, 12 * S, true); // Left arm (legacy mirror)
    } else {
      drawPart(36, 52, armW, 12, arm2X, armsY, armW * S, 12 * S); // Left arm
    }
    drawPart(8, 8, 8, 8, headX, headY, 8 * S, 8 * S); // Head

    // Outer Overlays
    if (!isLegacy) {
      drawPart(4, 36, 4, 12, leg1X, legsY, 4 * S, 12 * S); // Right pants
      drawPart(4, 52, 4, 12, leg2X, legsY, 4 * S, 12 * S); // Left pants
      drawPart(20, 36, 8, 12, torsoX, torsoY, 8 * S, 12 * S); // Torso jacket
      drawPart(44, 36, armW, 12, arm1X, armsY, armW * S, 12 * S); // Right sleeve
      drawPart(52, 52, armW, 12, arm2X, armsY, armW * S, 12 * S); // Left sleeve
    }
    drawPart(40, 8, 8, 8, headX, headY, 8 * S, 8 * S); // Head hat

  } else {
    // === BACK PERSPECTIVE ===
    // Cape behind back
    if (hasCape && capeImg && capeImg.complete && capeImg.naturalWidth) {
      const cK = capeImg.naturalWidth >= 64 ? capeImg.naturalWidth / 64 : 1;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(capeImg, 1 * cK, 1 * cK, 10 * cK, 16 * cK, torsoX - 1 * S, torsoY, 10 * S, 16 * S);
      ctx.restore();
    }

    // Base Layers
    if (isLegacy) {
      drawPart(12, 20, 4, 12, leg1X, legsY, 4 * S, 12 * S, true); // Left leg
    } else {
      drawPart(28, 52, 4, 12, leg1X, legsY, 4 * S, 12 * S);
    }
    drawPart(12, 20, 4, 12, leg2X, legsY, 4 * S, 12 * S); // Right leg
    drawPart(32, 20, 8, 12, torsoX, torsoY, 8 * S, 12 * S); // Torso
    if (isLegacy) {
      drawPart(52, 20, armW, 12, arm1X, armsY, armW * S, 12 * S, true); // Left arm
    } else {
      drawPart(isSlim ? 43 : 44, 52, armW, 12, arm1X, armsY, armW * S, 12 * S);
    }
    drawPart(isSlim ? 51 : 52, 20, armW, 12, arm2X, armsY, armW * S, 12 * S); // Right arm
    drawPart(24, 8, 8, 8, headX, headY, 8 * S, 8 * S); // Head

    // Outer Overlays
    if (!isLegacy) {
      drawPart(12, 52, 4, 12, leg1X, legsY, 4 * S, 12 * S);
      drawPart(12, 36, 4, 12, leg2X, legsY, 4 * S, 12 * S);
      drawPart(32, 36, 8, 12, torsoX, torsoY, 8 * S, 12 * S);
      drawPart(isSlim ? 59 : 60, 52, armW, 12, arm1X, armsY, armW * S, 12 * S);
      drawPart(isSlim ? 51 : 52, 36, armW, 12, arm2X, armsY, armW * S, 12 * S);
    }
    drawPart(56, 8, 8, 8, headX, headY, 8 * S, 8 * S); // Head hat
  }
}

function renderSkinStage() {
  const canvas = $('skinCanvas');
  if (!canvas) return;
  renderSkinPaperdoll(canvas, skinState.cachedImg, {
    isBack: skinState.isBack,
    model: skinState.previewModel,
    hasCape: skinState.hasCape,
    capeImg: skinState.cachedCapeImg,
  });
}

function updateSkinBadges() {
  const player = $('skinStagePlayerName');
  if (player) player.innerText = appState.activeAccount?.username || 'Player';

  const badgeSource = $('skinBadgeSource');
  if (badgeSource) {
    if (skinState.previewSource === 'ely') {
      badgeSource.innerText = skinState.previewUsername ? `Ely.by (${skinState.previewUsername})` : 'Ely.by Skin';
      badgeSource.className = 'chip chip--brand';
    } else if (skinState.previewSource === 'mojang') {
      badgeSource.innerText = skinState.previewUsername ? `Minecraft (${skinState.previewUsername})` : 'Minecraft Skin';
      badgeSource.className = 'chip chip--brand';
    } else if (skinState.previewSource === 'custom') {
      badgeSource.innerText = 'Custom PNG';
      badgeSource.className = 'chip chip--brand';
    } else {
      badgeSource.innerText = skinState.previewModel === 'slim' ? 'Alex (Default)' : 'Steve (Default)';
      badgeSource.className = 'chip';
    }
  }

  const badgeModel = $('skinBadgeModel');
  if (badgeModel) {
    badgeModel.innerText = skinState.previewModel === 'slim' ? 'Slim (3px)' : 'Classic (4px)';
  }

  const badgeCape = $('skinBadgeCape');
  if (badgeCape) {
    badgeCape.style.display = skinState.hasCape ? '' : 'none';
  }

  document.querySelectorAll('#skinModelSegmented .segmented__opt').forEach((b) => {
    b.classList.toggle('active', b.dataset.model === skinState.previewModel);
  });

  const flipLabel = $('skinFlipLabel');
  if (flipLabel) {
    flipLabel.innerText = skinState.isBack ? (t('skins.flipFront') || 'Front') : (t('skins.flipBack') || 'Back');
  }
}

function updateSkinPreview(dataUrl, options = {}) {
  skinState.previewDataUrl = dataUrl;
  if (options.model) skinState.previewModel = options.model;
  if (options.source) skinState.previewSource = options.source;
  if (options.username !== undefined) skinState.previewUsername = options.username;
  if (options.presetId !== undefined) skinState.activePresetId = options.presetId;
  if (options.hasCape !== undefined) skinState.hasCape = options.hasCape;
  if (options.capeUrl !== undefined) {
    skinState.capeUrl = options.capeUrl;
  } else if (!skinState.hasCape) {
    skinState.capeUrl = null;
  }

  document.querySelectorAll('#skinPresetsGrid .skin-preset-card').forEach((card) => {
    card.classList.toggle('active', !!skinState.activePresetId && card.dataset.presetId === skinState.activePresetId);
  });

  updateSkinBadges();

  if (skinState.capeUrl) {
    const cape = new Image();
    cape.onload = () => {
      skinState.cachedCapeImg = cape;
      renderSkinStage();
    };
    cape.onerror = () => {
      skinState.cachedCapeImg = null;
      renderSkinStage();
    };
    cape.src = skinState.capeUrl;
  } else {
    skinState.cachedCapeImg = null;
  }

  const img = new Image();
  img.onload = () => {
    skinState.cachedImg = img;
    renderSkinStage();
  };
  img.onerror = () => {
    console.warn('Could not load skin texture image');
  };
  img.src = dataUrl;
}

async function loadSkinManagerView() {
  const acc = appState.activeAccount;
  if (!acc) return;

  const accountSwitched = skinState.loadedAccountId !== acc.id;
  skinState.loadedAccountId = acc.id;

  $('skinStagePlayerName').innerText = acc.username;
  const elyInput = $('inputElyUsername');
  if (elyInput && (accountSwitched || !elyInput.value)) {
    elyInput.value = acc.elyUsername || acc.username;
  }
  const mojangInput = $('inputMojangUsername');
  if (mojangInput && (accountSwitched || !mojangInput.value)) {
    mojangInput.value = acc.username;
  }

  // Ely.by Account Status Banner
  const elyBanner = $('elyAccountStatusBanner');
  if (elyBanner) {
    if (acc.type === 'ely' || acc.elyEnabled) {
      elyBanner.style.display = 'flex';
      elyBanner.innerHTML = `
        <div class="ely-banner-info">
          <span class="chip chip--brand">${icon('check')} Connected</span>
          <span>Account: <strong>${escapeHtml(acc.elyUsername || acc.username)}</strong> (Ely.by)</span>
        </div>
        <button class="btn btn-secondary btn-sm" id="btnSyncActiveElySkin">
          ${icon('refresh-cw-01')}<span>Sync Active Skin</span>
        </button>
      `;
      elyBanner.querySelector('#btnSyncActiveElySkin')?.addEventListener('click', async () => {
        const u = acc.elyUsername || acc.username;
        if (elyInput) elyInput.value = u;
        await fetchElySkinUI();
      });
    } else {
      elyBanner.style.display = 'none';
    }
  }

  try {
    const active = await api.getActiveSkin(acc.id);
    if (active && active.dataUrl) {
      updateSkinPreview(active.dataUrl, {
        model: active.model || acc.skinModel || 'classic',
        source: active.source || acc.skinSource || 'default',
        username: active.elyUsername || active.username,
        presetId: null,
        hasCape: !!active.hasCape,
        capeUrl: active.capeDataUrl || null,
      });
    } else {
      updateSkinPreview('assets/skins/steve.png', {
        model: 'classic',
        source: 'preset',
        username: 'Steve',
        presetId: 'preset-steve',
        hasCape: false,
        capeUrl: null,
      });
    }
  } catch (err) {
    console.warn('Could not load active skin:', err.message);
  }

  try {
    const presets = await api.getSkinPresets();
    skinState.presets = presets || [];
    renderSkinPresets(skinState.presets);
  } catch (e) {
    console.warn('Could not load skin presets:', e.message);
  }
}

function renderSkinPresets(presets) {
  const container = $('skinPresetsGrid');
  if (!container) return;
  if (!presets || presets.length === 0) {
    container.innerHTML = `<div class="empty"><span>${t('skins.noPresets') || 'No presets found'}</span></div>`;
    return;
  }

  container.innerHTML = presets.map((p) => `
    <div class="skin-preset-card" data-preset-id="${escapeHtml(p.id)}">
      <canvas class="skin-preset-card__preview" width="32" height="64" data-preset-canvas="${escapeHtml(p.id)}"></canvas>
      <div class="skin-preset-card__title">${escapeHtml(p.title)}</div>
      <div class="skin-preset-card__meta">${escapeHtml(p.model === 'slim' ? 'Slim' : 'Classic')}</div>
    </div>
  `).join('');

  // Render previews for each preset card
  presets.forEach((p) => {
    const canvas = container.querySelector(`[data-preset-canvas="${p.id}"]`);
    if (!canvas) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      renderSkinPaperdoll(canvas, img, { isBack: false, model: p.model });
    };
    img.src = p.skinUrl;
  });
}

function selectSkinPreset(presetId) {
  const preset = skinState.presets.find((p) => p.id === presetId);
  if (!preset) return;
  updateSkinPreview(preset.skinUrl, {
    model: preset.model || 'classic',
    source: 'preset',
    username: preset.title,
    presetId: preset.id,
    hasCape: false,
    capeUrl: null,
  });
  showToast(`Loaded preset: ${preset.title}`, 'check');
}

async function fetchElySkinUI() {
  const input = $('inputElyUsername');
  const btn = $('btnFetchElySkin');
  const username = input?.value.trim();
  if (!username) {
    showToast('Please enter an Ely.by username', 'alert-triangle');
    input?.focus();
    return;
  }
  btn?.classList.add('is-busy');
  try {
    const res = await api.fetchElySkin(username);
    updateSkinPreview(res.skinUrl, {
      model: res.model || skinState.previewModel,
      source: 'ely',
      username: res.username,
      presetId: null,
      hasCape: !!res.capeUrl,
      capeUrl: res.capeUrl || null,
    });
    showToast(`Loaded Ely.by skin for ${res.username}!`, 'check');
  } catch (err) {
    showToast(err.message, 'alert-triangle');
  } finally {
    btn?.classList.remove('is-busy');
  }
}

async function fetchMojangSkinUI() {
  const input = $('inputMojangUsername');
  const btn = $('btnFetchMojangSkin');
  const username = input?.value.trim();
  if (!username) {
    showToast('Please enter a player username', 'alert-triangle');
    input?.focus();
    return;
  }
  btn?.classList.add('is-busy');
  try {
    const res = await api.fetchMojangSkin(username);
    updateSkinPreview(res.skinUrl, {
      model: res.model || skinState.previewModel,
      source: 'mojang',
      username: res.username,
      presetId: null,
      hasCape: !!res.capeUrl,
      capeUrl: res.capeUrl || null,
    });
    showToast(`Loaded Minecraft skin for ${res.username}!`, 'check');
  } catch (err) {
    showToast(err.message, 'alert-triangle');
  } finally {
    btn?.classList.remove('is-busy');
  }
}

async function browseCustomSkinUI() {
  const btn = $('btnBrowseCustomSkin');
  try {
    const filePath = await api.selectSkinFile();
    if (!filePath) return;
    btn?.classList.add('is-busy');
    const acc = appState.activeAccount;
    const res = await api.saveCustomSkin(acc.id, filePath, skinState.previewModel);
    acc.skinSource = 'custom';
    acc.skinModel = res.model || skinState.previewModel;
    acc.elyEnabled = false;
    updateSkinPreview(res.skinUrl, {
      model: res.model || skinState.previewModel,
      source: 'custom',
      username: 'Custom',
      presetId: null,
      hasCape: false,
      capeUrl: null,
    });
    await refreshAccountSkinsCache();
    renderHeroUI();
    renderAccounts();
    showToast('Imported & equipped custom skin!', 'check');
  } catch (err) {
    showToast(err.message, 'alert-triangle');
  } finally {
    btn?.classList.remove('is-busy');
  }
}

async function applySkinUI() {
  const acc = appState.activeAccount;
  if (!acc) {
    showToast('No active account selected', 'alert-triangle');
    return;
  }
  if (!skinState.previewDataUrl) {
    showToast('No skin selected to equip', 'alert-triangle');
    return;
  }

  const btn = $('btnApplySkin');
  btn?.classList.add('is-busy');
  try {
    const applied = await api.applySkin(acc.id, {
      source: skinState.previewSource,
      username: skinState.previewUsername,
      model: skinState.previewModel,
      dataUrl: skinState.previewDataUrl,
      capeUrl: skinState.hasCape ? skinState.capeUrl : null,
    });

    acc.skinSource = skinState.previewSource;
    acc.skinModel = skinState.previewModel;
    acc.skinUpdatedAt = applied?.skinUpdatedAt || new Date().toISOString();
    if (skinState.previewSource === 'ely') {
      acc.elyUsername = skinState.previewUsername || acc.username;
      acc.elyEnabled = acc.type === 'ely' && acc.elyUsername.toLowerCase() === acc.username.toLowerCase();
    } else {
      acc.elyEnabled = false;
    }

    await refreshAccountSkinsCache();
    renderHeroUI();
    renderAccounts();
    updateSkinBadges();
    showToast(`Equipped skin to ${acc.username}!`, 'check');
  } catch (err) {
    showToast(`Failed to equip skin: ${err.message}`, 'alert-triangle');
  } finally {
    btn?.classList.remove('is-busy');
  }
}

function setupSkinManager() {
  $('btnFetchElySkin')?.addEventListener('click', fetchElySkinUI);
  $('inputElyUsername')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') fetchElySkinUI();
  });

  $('btnFetchMojangSkin')?.addEventListener('click', fetchMojangSkinUI);
  $('inputMojangUsername')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') fetchMojangSkinUI();
  });

  $('btnBrowseCustomSkin')?.addEventListener('click', browseCustomSkinUI);
  $('btnApplySkin')?.addEventListener('click', applySkinUI);

  $('btnFlipSkin')?.addEventListener('click', () => {
    skinState.isBack = !skinState.isBack;
    updateSkinBadges();
    renderSkinStage();
  });

  document.querySelectorAll('#skinModelSegmented .segmented__opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      skinState.previewModel = btn.dataset.model || 'classic';
      updateSkinBadges();
      renderSkinStage();
    });
  });
}

// ----------------------------------------------------------------------
// Browse (Modrinth)
// ----------------------------------------------------------------------
function modSkeletons(n = 6) {
  return Array.from({ length: n }, () => `
    <div class="mcard skeleton">
      <div class="mcard__head">
        <div class="mod-icon sk"></div>
        <div class="mcard__titles">
          <div class="sk" style="height:14px;width:55%;margin-top:4px"></div>
          <div class="sk" style="height:10px;width:30%;margin-top:8px"></div>
        </div>
      </div>
      <div class="sk" style="height:10px;width:92%"></div>
      <div class="sk" style="height:10px;width:70%"></div>
    </div>`).join('');
}

let searchSeq = 0;

async function performModSearch() {
  const query = $('modSearchInput')?.value.trim() || '';
  const version = $('filterModVersion')?.value || '';
  const projectType = getProjectType();
  const loader = projectType === 'mod' ? ($('filterModLoader')?.value || '') : '';
  const sortBy = $('filterModSort')?.value || 'downloads';
  const container = $('modsListContainer');
  if (!container) return;

  const seq = ++searchSeq;
  container.innerHTML = modSkeletons();

  try {
    const hits = await api.searchModrinth({ query, projectType, loader, version, index: sortBy, limit: 40 });
    if (seq !== searchSeq) return;

    lastModHits = new Map(hits.map((h) => [h.id, h]));

    if (hits.length === 0) {
      container.innerHTML = `<div class="empty">${icon('search-md')}<span>${t('mods.noResults')}</span></div>`;
      return;
    }

    container.innerHTML = hits.map((hit, i) => {
      const typeIcon = hit.projectType === 'resourcepack' ? 'paint-pour' : (hit.projectType === 'shader' ? 'sun' : 'package');
      const iconHtml = hit.iconUrl
        ? `<img src="${escapeHtml(hit.iconUrl)}" alt="" loading="lazy" />`
        : icon(typeIcon);
      const downloads = hit.downloads ? compactFmt.format(Number(hit.downloads)) : '0';
      const category = hit.categories && hit.categories[0] ? hit.categories[0].replace(/-/g, ' ') : null;
      const by = t('mods.by');

      return `
        <div class="mcard" data-mod="${escapeHtml(hit.id)}" style="animation-delay:${Math.min(i, 12) * 25}ms">
          <div class="mcard__head">
            <div class="mod-icon">${iconHtml}</div>
            <div class="mcard__titles">
              <div class="mcard__title">${escapeHtml(hit.title)}</div>
              <div class="mcard__author">${by ? by + ' ' : ''}${escapeHtml(hit.author || 'Unknown')}</div>
              <div class="mcard__desc">${escapeHtml(hit.description || '')}</div>
            </div>
          </div>
          <div class="mcard__foot">
            <div class="mcard__stats">
              <span class="chip">${icon('download-01')}${downloads}</span>
              ${category ? `<span class="chip" style="text-transform:capitalize">${escapeHtml(category)}</span>` : ''}
            </div>
            ${installButtonHtml(hit.id)}
          </div>
        </div>`;
    }).join('');
  } catch (e) {
    if (seq !== searchSeq) return;
    container.innerHTML = `<div class="empty empty--error">${icon('alert-triangle')}<span>${escapeHtml(e.message)}</span></div>`;
  }
}

// Mod Details Modal with full version list & live filtering
window.openModDetailsModal = async (projectId) => {
  const modal = $('modalModDetails');
  if (!modal) return;
  modal.classList.add('open');

  const hit = lastModHits.get(projectId);
  $('modDetailTitle').innerText = hit ? hit.title : '...';
  $('modDetailAuthor').innerText = hit ? `${hit.author || ''}` : '';
  $('modDetailDesc').innerText = hit ? (hit.description || '') : '';
  setModDetailIcon(hit ? hit.iconUrl : '', hit ? hit.projectType : 'mod');
  $('modDetailVersionsList').innerHTML = `<div class="empty">${t('mods.loadingVersions')}</div>`;

  if (appState.activeInstance) {
    $('modDetailActiveInstanceBadge').innerText = `${appState.activeInstance.name}  ·  ${instanceTitle(appState.activeInstance)}`;
  }

  $('inputFilterModalVersions').value = '';
  const loaderFilterEl = $('selectFilterModalLoader');
  if (loaderFilterEl) {
    loaderFilterEl.value = '';
    loaderFilterEl.style.display = (hit?.projectType || 'mod') === 'mod' ? '' : 'none';
  }

  try {
    const details = await api.getModDetails(projectId);
    modalLoadedProject = { id: projectId, ...details.project };
    modalLoadedVersions = details.versions || [];

    $('modDetailTitle').innerText = modalLoadedProject.title;
    const dl = modalLoadedProject.downloads ? compactFmt.format(Number(modalLoadedProject.downloads)) : '0';
    const by = t('mods.by');
    const authorName = (hit && hit.author) || modalLoadedProject.author || 'Creator';
    $('modDetailAuthor').innerText = `${by ? by + ' ' : ''}${authorName}  ·  ${dl} ${t('mods.downloads')}`;
    $('modDetailDesc').innerText = modalLoadedProject.description || '';
    setModDetailIcon(modalLoadedProject.icon_url || (hit && hit.iconUrl), modalLoadedProject.project_type);

    if (loaderFilterEl) {
      loaderFilterEl.style.display = modalLoadedProject.project_type === 'mod' ? '' : 'none';
    }

    renderModalVersionsList();
  } catch (err) {
    $('modDetailDesc').innerText = `Failed to load details: ${err.message}`;
    $('modDetailVersionsList').innerHTML = '';
  }
};

function setModDetailIcon(url, projectType = 'mod') {
  const box = $('modDetailAvatarBox');
  if (url) {
    box.innerHTML = `<img src="${escapeHtml(url)}" id="modDetailIcon" alt="" />`;
  } else {
    const typeIcon = projectType === 'resourcepack' ? 'paint-pour' : (projectType === 'shader' ? 'sun' : 'package');
    box.innerHTML = `<img src="" id="modDetailIcon" alt="" style="display:none" />${icon(typeIcon)}`;
  }
}

function renderModalVersionsList() {
  const container = $('modDetailVersionsList');
  const countEl = $('modDetailVersionsCount');
  if (!container) return;

  const isMod = !modalLoadedProject || modalLoadedProject.project_type === 'mod';
  const filterText = ($('inputFilterModalVersions')?.value || '').trim().toLowerCase();
  const filterLoader = ($('selectFilterModalLoader')?.value || '').trim().toLowerCase();

  const activeMcVer = appState.activeInstance ? appState.activeInstance.gameVersion : '';
  const activeLoader = appState.activeInstance && appState.activeInstance.loaderType ? appState.activeInstance.loaderType.toLowerCase() : '';
  const currentInstall = modalLoadedProject ? installedContent[modalLoadedProject.id] : null;

  const filtered = modalLoadedVersions.filter((v) => {
    if (filterText) {
      const matchName = (v.version_number || v.name || '').toLowerCase().includes(filterText);
      const matchGameVer = v.game_versions && v.game_versions.some((gv) => gv.toLowerCase().includes(filterText));
      if (!matchName && !matchGameVer) return false;
    }
    if (isMod && filterLoader) {
      const matchLoader = v.loaders && v.loaders.some((l) => l.toLowerCase() === filterLoader);
      if (!matchLoader) return false;
    }
    return true;
  });

  if (countEl) countEl.innerText = `${t('mods.availableVersions')}  ${filtered.length} / ${modalLoadedVersions.length}`;

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty">${t('mods.noVersionMatch')}</div>`;
    return;
  }

  container.innerHTML = filtered.map((v) => {
    let mcVer = 'All versions';
    if (v.game_versions && v.game_versions.length) {
      if (v.game_versions.length <= 4) {
        mcVer = v.game_versions.join(', ');
      } else {
        mcVer = `${v.game_versions[0]} – ${v.game_versions[v.game_versions.length - 1]} (${v.game_versions.length} versions)`;
      }
    }
    const loaders = isMod
      ? (v.loaders && v.loaders.length ? v.loaders.map(loaderLabel).join(', ') : 'Universal')
      : (v.loaders && v.loaders.length && !v.loaders.includes('minecraft') ? v.loaders.map((l) => l.charAt(0).toUpperCase() + l.slice(1)).join(', ') : 'Universal');
    const isExactMatch = activeMcVer && v.game_versions && v.game_versions.includes(activeMcVer) &&
      (!isMod || !activeLoader || (v.loaders && v.loaders.map((l) => l.toLowerCase()).includes(activeLoader)));
    const versionKey = v.id || v.version_number;
    const isInstalledVer = currentInstall && (currentInstall.versionId === v.id || currentInstall.versionId === v.version_number);

    return `
      <div class="version-row ${isExactMatch ? 'match' : ''}">
        <div class="version-row__text">
          <div class="version-row__name">
            <span>${escapeHtml(v.version_number || v.name)}</span>
            ${isExactMatch ? `<span class="chip chip--brand">${icon('check')}${t('mods.matchesProfile')}</span>` : ''}
          </div>
          <div class="version-row__meta">${escapeHtml(mcVer)}  ·  ${escapeHtml(loaders)}</div>
        </div>
        ${isInstalledVer
          ? `<button class="btn btn-ghost btn-sm is-installed" data-install-version="${escapeHtml(versionKey)}" title="${escapeHtml(t('mods.reinstallHint'))}">${icon('check')}<span>${t('mods.installed')}</span></button>`
          : `<button class="btn btn-primary btn-sm" data-install-version="${escapeHtml(versionKey)}">${icon('download-01')}<span>${t('mods.install')}</span></button>`}
      </div>`;
  }).join('');
}

window.installMod = async (projectId, title) => {
  if (!appState.activeInstance) {
    showToast('Please select an instance first.', 'alert-triangle');
    return;
  }
  if (installingProjects.has(projectId)) return;
  installingProjects.add(projectId);
  updateInstallButtons();
  showToast(`Resolving & downloading ${title}...`, 'download-01');

  try {
    const res = await api.installMod(appState.activeInstance.id, projectId);
    if (!installedContent) installedContent = {};
    installedContent[projectId] = { versionId: res.versionNumber, type: res.projectType, filename: res.filename };
    installedContentFor = appState.activeInstance.id;

    if (res.alreadyInstalled) {
      showToast(`${res.title || title} is already up to date.`, 'check');
    } else {
      const depCount = res.dependencies ? res.dependencies.length : 0;
      const depMsg = depCount > 0 ? ` (+${depCount} dependencies)` : '';
      showToast(`Installed ${res.filename}${depMsg}`, 'check');
    }

    if (res.warnings && res.warnings.length > 0) {
      for (const w of res.warnings) showToast(w, 'alert-triangle');
    }
  } catch (err) {
    showToast(`Install failed: ${err.message}`, 'alert-triangle');
  } finally {
    installingProjects.delete(projectId);
    updateInstallButtons();
  }
};

window.installModVersion = async (projectId, versionKey, title) => {
  if (!appState.activeInstance) {
    showToast('Please select an instance first.', 'alert-triangle');
    return;
  }
  if (installingProjects.has(projectId)) return;
  installingProjects.add(projectId);
  updateInstallButtons();
  showToast(`Downloading ${title}...`, 'download-01');

  try {
    const res = await api.installMod(appState.activeInstance.id, projectId, versionKey);
    if (!installedContent) installedContent = {};
    installedContent[projectId] = { versionId: res.versionNumber, type: res.projectType, filename: res.filename };
    installedContentFor = appState.activeInstance.id;

    showToast(`Installed ${res.filename} to ${appState.activeInstance.name}`, 'check');
    $('modalModDetails')?.classList.remove('open');

    if (res.warnings && res.warnings.length > 0) {
      for (const w of res.warnings) showToast(w, 'alert-triangle');
    }
  } catch (err) {
    showToast(`Install failed: ${err.message}`, 'alert-triangle');
  } finally {
    installingProjects.delete(projectId);
    updateInstallButtons();
  }
};

// ----------------------------------------------------------------------
// Launch
// ----------------------------------------------------------------------
function setLaunchState(state) {
  const btn = $('btnLaunchGame');
  const btnText = $('launchBtnText');
  if (!btn || !btnText) return;
  btn.disabled = state !== 'idle';
  btn.classList.toggle('is-running', state === 'running');
  const key = state === 'starting' ? 'game.starting' : state === 'running' ? 'game.running' : 'game.launch';
  btnText.setAttribute('data-i18n', key);
  btnText.innerText = t(key);
}

async function launchGame() {
  if (!appState.activeInstance || !appState.activeAccount) {
    showToast('Please select an instance and account first.', 'alert-triangle');
    return;
  }

  setLaunchState('starting');

  switchTab('console');
  appendConsoleLog('[WIPE/LAUNCH]', `Preparing instance '${appState.activeInstance.name}' (MC ${appState.activeInstance.gameVersion} - ${loaderLabel(appState.activeInstance.loaderType)})...`);
  appendConsoleLog('[WIPE/AUTH]', `Offline player: ${appState.activeAccount.username} (${appState.activeAccount.uuid})`);

  try {
    await api.launchGame(appState.activeInstance.id, appState.activeAccount.id);
    setLaunchState('running');
  } catch (err) {
    appendConsoleLog('[WIPE/ERROR]', `Launch error: ${err.message}`);
    showToast(`Launch failed: ${err.message}`, 'alert-triangle');
    setLaunchState('idle');
  }
}

function showJoinedNotificationToast(account, instance) {
  if (appState.config && appState.config.showJoinedNotification === false) return;
  const toast = $('wipeJoinedNotification');
  const avatar = $('joinedToastAvatar');
  const subtitle = $('joinedToastSubtitle');
  if (!toast) return;

  const username = account ? account.username : 'WipePlayer';
  if (avatar) {
    avatar.dataset.head = '';
    avatar.src = headUrl(account || username);
  }
  if (subtitle) subtitle.innerText = `${t('joined.playing')} ${instance ? instance.name : 'Minecraft'}`;

  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2800);
}

api.onGameReady && api.onGameReady((data) => {
  showJoinedNotificationToast(data?.account || appState.activeAccount, data?.instance || appState.activeInstance);
});

api.onLog((logText) => {
  appendConsoleLog('[GAME]', logText);
});

api.onProgress((prog) => {
  if (prog.status) {
    appendConsoleLog('[WIPE/SETUP]', prog.status);
    showToast(prog.status, 'loading-02');
  }
});

api.onGameExit((code) => {
  setLaunchState('idle');
  appendConsoleLog('[WIPE/EXIT]', `Game process closed with code: ${code}`);
  showToast(`Minecraft closed (code ${code})`, 'info-circle');
});

function logLevel(tag, msg) {
  if (/ERROR|FATAL|Exception/i.test(tag) || /\b(ERROR|FATAL)\b|Exception/.test(msg)) return 'log--error';
  if (/\bWARN/.test(msg)) return 'log--warn';
  if (tag === '[GAME]') return 'log--game';
  if (/EXIT|READY/.test(tag)) return 'log--ok';
  return 'log--info';
}

function appendConsoleLog(tag, msg) {
  const viewer = $('consoleViewer');
  if (!viewer) return;

  const nearBottom = viewer.scrollHeight - viewer.scrollTop - viewer.clientHeight < 40;
  const time = new Date().toLocaleTimeString([], { hour12: false });
  const line = document.createElement('div');
  line.className = `log-entry ${logLevel(tag, String(msg))}`;
  line.innerHTML = `
    <span class="log-t">${time}</span>
    <span class="log-badge">${escapeHtml(tag.replace(/^\[|\]$/g, ''))}</span>
    <span class="log-text">${escapeHtml(msg)}</span>
  `;
  viewer.appendChild(line);
  if (nearBottom) viewer.scrollTop = viewer.scrollHeight;
}

// ----------------------------------------------------------------------
// Settings
// ----------------------------------------------------------------------
function updateRangeFill(slider) {
  const pct = ((slider.value - slider.min) / (slider.max - slider.min)) * 100;
  slider.style.setProperty('--fill', `${pct}%`);
}

function loadSettingsUI() {
  if (!appState.config) return;
  const ramSlider = $('settingRamSlider');
  const ramValue = $('settingRamValue');

  if (ramSlider) {
    ramSlider.value = appState.config.maxRamMb || 4096;
    if (ramValue) ramValue.innerText = `${ramSlider.value} MB`;
    updateRangeFill(ramSlider);
    ramSlider.oninput = () => {
      if (ramValue) ramValue.innerText = `${ramSlider.value} MB`;
      updateRangeFill(ramSlider);
    };
  }

  $('settingJavaPath').value = appState.config.customJavaPath || '';
  $('settingJvmFlags').value = appState.config.jvmFlags || '';
  $('settingGameWidth').value = appState.config.gameWidth || 1920;
  $('settingGameHeight').value = appState.config.gameHeight || 1080;
  $('settingCloseOnLaunch').checked = !!appState.config.closeOnLaunch;
  $('settingShowSnapshots').checked = !!appState.config.showSnapshots;
  $('settingShowJoinedNotification').checked = appState.config.showJoinedNotification !== false;
  $('settingShowWelcome').checked = appState.config.showWelcome !== false;
  if ($('settingAutoUpdate')) {
    $('settingAutoUpdate').checked = appState.config.autoUpdate !== false;
  }
  refreshUpdaterSettingsRow();

  applyTheme(appState.config.theme || 'dark');
  $('settingLanguage').value = appState.config.language || 'en';
}

async function saveSettingsUI() {
  appState.config.maxRamMb = parseInt($('settingRamSlider').value, 10) || 4096;
  appState.config.customJavaPath = $('settingJavaPath').value.trim();
  appState.config.jvmFlags = $('settingJvmFlags').value.trim();
  appState.config.gameWidth = parseInt($('settingGameWidth').value, 10) || 1920;
  appState.config.gameHeight = parseInt($('settingGameHeight').value, 10) || 1080;
  appState.config.closeOnLaunch = $('settingCloseOnLaunch').checked;
  appState.config.showSnapshots = $('settingShowSnapshots').checked;
  appState.config.showJoinedNotification = $('settingShowJoinedNotification').checked;
  appState.config.showWelcome = $('settingShowWelcome').checked;
  if ($('settingAutoUpdate')) {
    appState.config.autoUpdate = $('settingAutoUpdate').checked;
  }

  await api.saveConfig(appState.config);
  populateVersionDropdown(appState.manifest);
  renderHeroUI();
  showToast(t('toast.settingsSaved'), 'check');
}

function rerenderLocalized() {
  applyStaticTranslations();
  renderHomeUI();
  renderHeroUI();
  renderInstances();
  renderAccounts();
  refreshUpdaterSettingsRow();
  refreshUpdaterModalLabels();
  requestAnimationFrame(() => updateNavIndicator(appState.currentTab, false));
  if (appState.currentTab === 'mods') performModSearch();
}

// ----------------------------------------------------------------------
// Delegated clicks for rendered lists
// ----------------------------------------------------------------------
function setupDelegation() {
  document.addEventListener('click', (e) => {
    const el = (sel) => e.target.closest(sel);
    let n;

    if ((n = el('[data-play-instance]'))) {
      e.stopPropagation();
      selectInstance(n.dataset.playInstance, true);
      return launchGame();
    }
    if ((n = el('[data-folder-instance]'))) {
      e.stopPropagation();
      return openInstanceFolder(n.dataset.folderInstance);
    }
    if ((n = el('[data-delete-instance]'))) {
      e.stopPropagation();
      return deleteInstance(n.dataset.deleteInstance);
    }
    if ((n = el('[data-select-instance]'))) {
      return selectInstance(n.dataset.selectInstance);
    }
    if ((n = el('[data-select-account]'))) {
      e.stopPropagation();
      return selectAccount(n.dataset.selectAccount);
    }
    if ((n = el('[data-remove-account]'))) {
      return removeAccount(n.dataset.removeAccount);
    }
    if ((n = el('[data-install-mod]'))) {
      e.stopPropagation();
      const hit = lastModHits.get(n.dataset.installMod);
      return installMod(n.dataset.installMod, hit ? hit.title : n.dataset.installMod);
    }
    if ((n = el('[data-install-version]'))) {
      if (!modalLoadedProject) return;
      return installModVersion(modalLoadedProject.id, n.dataset.installVersion, modalLoadedProject.title);
    }
    if ((n = el('[data-mod]'))) {
      return openModDetailsModal(n.dataset.mod);
    }
    if ((n = el('[data-preset-id]'))) {
      return selectSkinPreset(n.dataset.presetId);
    }
  });
}

// ----------------------------------------------------------------------
// Static listeners
// ----------------------------------------------------------------------
function closeModal(id) {
  $(id)?.classList.remove('open');
}

function setupEventListeners() {
  setupSkinManager();
  $('btnLaunchGame')?.addEventListener('click', launchGame);
  $('btnOpenCurrentFolder')?.addEventListener('click', () => {
    if (appState.activeInstance) openInstanceFolder(appState.activeInstance.id);
  });

  $('btnBrowseJava')?.addEventListener('click', async () => {
    try {
      const selected = await api.selectJavaFile();
      if (selected) {
        $('settingJavaPath').value = selected;
        showToast('Java path selected', 'check');
      }
    } catch (e) {
      console.warn(e);
    }
  });

  // Browse search & filters
  $('btnSearchMods')?.addEventListener('click', performModSearch);
  let searchDebounce;
  $('modSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(searchDebounce);
      performModSearch();
    }
  });
  $('modSearchInput')?.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(performModSearch, 450);
  });
  $('filterModVersion')?.addEventListener('change', performModSearch);
  $('filterModSort')?.addEventListener('change', performModSearch);

  // Modal version filtering
  $('inputFilterModalVersions')?.addEventListener('input', renderModalVersionsList);
  $('selectFilterModalLoader')?.addEventListener('change', renderModalVersionsList);
  $('btnCloseModDetails')?.addEventListener('click', () => closeModal('modalModDetails'));

  // Settings
  $('btnSaveSettings')?.addEventListener('click', saveSettingsUI);
  $('settingLanguage')?.addEventListener('change', (e) => {
    const lang = e.target.value;
    appState.config.language = lang;
    api.saveConfig(appState.config);
    setLanguage(lang);
    rerenderLocalized();
  });

  // Console
  $('btnClearConsole')?.addEventListener('click', () => {
    const viewer = $('consoleViewer');
    if (viewer) viewer.innerHTML = '';
  });
  $('btnCopyLogs')?.addEventListener('click', () => {
    const viewer = $('consoleViewer');
    if (viewer) {
      navigator.clipboard.writeText(viewer.innerText);
      showToast('Logs copied to clipboard', 'clipboard-check');
    }
  });

  // Quick add player (settings > accounts)
  $('btnQuickAddPlayer')?.addEventListener('click', async () => {
    const input = $('quickAddUsernameInput');
    if (await addAccount(input.value.trim())) input.value = '';
  });
  $('quickAddUsernameInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btnQuickAddPlayer')?.click();
  });
  $('btnQuickAddEly')?.addEventListener('click', () => openAddAccountModal('ely'));
  $('btnOpenElyLoginModal')?.addEventListener('click', () => openAddAccountModal('ely'));

  // Modal: add account
  let currentAddAccountType = 'offline';
  let isElyAuthorizing = false;

  function resetElyOAuthUI() {
    isElyAuthorizing = false;
    const btn = $('btnAuthorizeEly');
    const waiting = $('elyOAuthWaiting');
    if (btn) {
      btn.style.display = 'inline-flex';
      btn.disabled = false;
    }
    if (waiting) waiting.style.display = 'none';
  }

  function switchAddAccountTab(type = 'offline') {
    currentAddAccountType = type;
    document.querySelectorAll('#accountTypeSegmented .segmented__opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.accType === type);
    });
    const offSec = $('sectionAccountOffline');
    const elySec = $('sectionAccountEly');
    const title = $('modalAccountTitle');
    const submitBtn = $('btnSubmitAddAccount');

    if (type === 'ely') {
      if (offSec) offSec.style.display = 'none';
      if (elySec) elySec.style.display = 'block';
      if (title) title.innerText = 'Authorize Ely.by';
      if (submitBtn) submitBtn.style.display = 'none';
      resetElyOAuthUI();
    } else {
      if (offSec) offSec.style.display = 'block';
      if (elySec) elySec.style.display = 'none';
      if (title) title.innerText = t('modal.addAccount') || 'Add Account';
      if (submitBtn) submitBtn.style.display = 'inline-flex';
      setTimeout(() => $('inputCrackUsername')?.focus(), 50);
    }
  }

  async function startElyAuthorizationFlow() {
    if (isElyAuthorizing) return;
    isElyAuthorizing = true;
    const btn = $('btnAuthorizeEly');
    const waiting = $('elyOAuthWaiting');
    if (btn) btn.disabled = true;
    if (waiting) waiting.style.display = 'flex';

    try {
      showToast('Opening Ely.by authorization in browser...', 'globe-01');
      const acc = await api.startElyOAuth();
      appState.accounts = await api.getAccounts();
      if (!appState.accounts.find((a) => a.id === acc.id)) appState.accounts.push(acc);
      appState.activeAccount = acc;
      appState.config.activeAccountId = acc.id;
      await api.saveConfig(appState.config);

      // Auto-sync their official skin from Ely.by
      try {
        const skinRes = await api.fetchElySkin(acc.username);
        if (skinRes && skinRes.skinUrl) {
          await api.applySkin(acc.id, {
            source: 'ely',
            username: acc.username,
            model: skinRes.model || 'classic',
            dataUrl: skinRes.skinUrl,
            capeUrl: skinRes.capeUrl || null,
          });
          acc.skinSource = 'ely';
          acc.skinModel = skinRes.model || 'classic';
          acc.elyEnabled = true;
        }
      } catch (_) {}

      await refreshAccountSkinsCache();
      renderHeroUI();
      renderAccounts();
      loadSkinManagerView();
      closeModal('modalAddAccount');
      showToast(`Authorized Ely.by as ${acc.username}!`, 'check');
    } catch (err) {
      showToast(`Ely.by: ${err.message}`, 'alert-triangle');
    } finally {
      resetElyOAuthUI();
    }
  }

  $('btnAuthorizeEly')?.addEventListener('click', startElyAuthorizationFlow);

  document.querySelectorAll('#accountTypeSegmented .segmented__opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchAddAccountTab(btn.dataset.accType || 'offline');
    });
  });

  window.openAddAccountModal = (defaultType = 'offline') => {
    closeAccountMenu();
    switchAddAccountTab(defaultType);
    $('modalAddAccount')?.classList.add('open');
  };

  const closeAccountModalHandler = () => {
    if (isElyAuthorizing) {
      api.cancelElyOAuth?.();
      resetElyOAuthUI();
    }
    closeModal('modalAddAccount');
  };

  $('btnCloseAddAccount')?.addEventListener('click', closeAccountModalHandler);
  $('btnCancelAddAccount')?.addEventListener('click', closeAccountModalHandler);
  $('btnSubmitAddAccount')?.addEventListener('click', async () => {
    const input = $('inputCrackUsername');
    if (await addAccount(input.value.trim())) {
      input.value = '';
      closeModal('modalAddAccount');
    }
  });
  $('inputCrackUsername')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btnSubmitAddAccount')?.click();
  });

  // Modal: create instance
  window.openNewInstanceModal = () => {
    $('modalCreateInstance').classList.add('open');
    setTimeout(() => $('inputInstanceName').select(), 50);
  };
  $('btnCloseCreateInstance')?.addEventListener('click', () => closeModal('modalCreateInstance'));
  $('btnCancelCreateInstance')?.addEventListener('click', () => closeModal('modalCreateInstance'));
  $('btnSubmitCreateInstance')?.addEventListener('click', async () => {
    const name = $('inputInstanceName').value.trim();
    const gameVersion = $('selectMcVersion').value;
    const loaderType = $('selectLoader').value;

    if (!name) {
      showToast('Please enter an instance name.', 'alert-triangle');
      return;
    }

    try {
      const newInst = await api.createInstance({
        name,
        gameVersion,
        loaderType,
        ramMb: appState.config.maxRamMb || 4096,
      });

      appState.instances = await api.getInstances();
      if (!appState.instances.find((i) => i.id === newInst.id)) appState.instances.push(newInst);
      appState.activeInstance = newInst;
      appState.config.activeInstanceId = newInst.id;
      await api.saveConfig(appState.config);

      renderHeroUI();
      renderInstances();

      closeModal('modalCreateInstance');
      showToast(`Created instance: ${name}`, 'check');
      switchTab('instances');
    } catch (e) {
      showToast(`Error: ${e.message}`, 'alert-triangle');
    }
  });

  // Close modals on backdrop click / Escape
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('mousedown', (e) => {
      if (e.target === m) {
        if (m.id === 'modalUpdater' && isDownloadingUpdate) return;
        m.classList.remove('open');
      }
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeAccountMenu();
    document.querySelectorAll('.modal.open').forEach((m) => {
      if (m.id === 'modalUpdater' && isDownloadingUpdate) return;
      m.classList.remove('open');
    });
  });
}

// ----------------------------------------------------------------------
// Auto Updater (GitHub Releases — "UPDATE BULUNDU" / "UPDATE AVAILABLE")
// ----------------------------------------------------------------------
let pendingUpdateInfo = null;
let isCheckingUpdate = false;
let isDownloadingUpdate = false;

function formatBytesMb(bytes) {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderReleaseNotesHtml(rawBody) {
  const cleaned = (rawBody || '').trim();
  if (!cleaned) {
    return `<div class="updater-note-line">${escapeHtml(t('updater.noNotes'))}</div>`;
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return `<div class="updater-note-line">${escapeHtml(t('updater.noNotes'))}</div>`;
  }

  return lines
    .map((line) => {
      if (/^#{1,4}\s+/.test(line)) {
        const heading = line.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '');
        return `<div class="updater-note-heading">${escapeHtml(heading)}</div>`;
      }
      const item = line.replace(/^[-*•]\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1');
      return `<div class="updater-note-line">${escapeHtml(item)}</div>`;
    })
    .join('');
}

function refreshUpdaterSettingsRow() {
  const desc = $('settingUpdateVersionDesc');
  if (!desc) return;
  const ver = appState.systemInfo?.appVersion || '11.1.3';
  const mode = appState.systemInfo?.isPortable ? t('updater.targetPortable') : t('updater.targetSetup');
  desc.textContent = `${APP_VERSION} (v${ver}) · ${mode}`;
}

function refreshUpdaterModalLabels() {
  if (!pendingUpdateInfo) return;
  const navLbl = $('navUpdateLabel');
  if (navLbl) {
    navLbl.textContent = `${t('updater.navPill')} · v${pendingUpdateInfo.latestVersion}`;
  }
  const targetChip = $('updaterTargetChip');
  if (targetChip) {
    targetChip.textContent = pendingUpdateInfo.isPortable
      ? t('updater.targetPortable')
      : t('updater.targetSetup');
  }
  const notesEl = $('updaterNotesBody');
  if (notesEl && !pendingUpdateInfo.releaseNotes) {
    notesEl.innerHTML = renderReleaseNotesHtml('');
  }
  const laterBtn = $('btnUpdaterLater');
  if (laterBtn) {
    laterBtn.textContent = isDownloadingUpdate ? t('updater.cancel') : t('updater.later');
  }
}

function populateAndOpenUpdaterModal(info) {
  if (!info) return;
  pendingUpdateInfo = info;

  const navBtn = $('btnNavUpdate');
  const navLbl = $('navUpdateLabel');
  if (navBtn) navBtn.hidden = false;
  if (navLbl) navLbl.textContent = `${t('updater.navPill')} · v${info.latestVersion}`;

  if ($('updaterReleaseTitle')) $('updaterReleaseTitle').textContent = info.releaseName || `WIPE v${info.latestVersion}`;
  if ($('updaterCurrentVer')) $('updaterCurrentVer').textContent = `v${info.currentVersion}`;
  if ($('updaterLatestVer')) {
    $('updaterLatestVer').textContent =
      info.updateReason === 'build' ? `v${info.latestVersion} · rev` : `v${info.latestVersion}`;
  }
  if ($('updaterTargetChip')) {
    $('updaterTargetChip').textContent = info.isPortable
      ? t('updater.targetPortable')
      : t('updater.targetSetup');
  }
  if ($('updaterAssetSize')) {
    $('updaterAssetSize').textContent = info.asset?.size ? formatBytesMb(info.asset.size) : '';
  }
  if ($('updaterPublishedDate')) {
    if (info.publishedAt) {
      const d = new Date(info.publishedAt);
      $('updaterPublishedDate').textContent = Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } else {
      $('updaterPublishedDate').textContent = '';
    }
  }
  if ($('updaterNotesBody')) {
    $('updaterNotesBody').innerHTML = renderReleaseNotesHtml(info.releaseNotes);
  }

  if (!isDownloadingUpdate) {
    const progWrap = $('updaterProgressWrap');
    const progFill = $('updaterProgressFill');
    const confirmBtn = $('btnUpdaterConfirm');
    const laterBtn = $('btnUpdaterLater');
    if (progWrap) progWrap.hidden = true;
    if (progFill) progFill.style.width = '0%';
    if (laterBtn) {
      laterBtn.disabled = false;
      laterBtn.textContent = t('updater.later');
    }
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.classList.remove('is-busy');
      confirmBtn.innerHTML = `${icon('download-01')}<span id="btnUpdaterConfirmLabel">${escapeHtml(t('updater.downloadInstall'))}</span>`;
    }
  }

  $('modalUpdater')?.classList.add('open');
}

function waitUntilWelcomeCleared(maxWaitMs = 12000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const poll = () => {
      const welcomeActive =
        document.visibilityState !== 'visible' ||
        document.body.classList.contains('is-welcome') ||
        Boolean($('welcome')?.isConnected);
      if (!welcomeActive || Date.now() - started >= maxWaitMs) {
        return resolve();
      }
      setTimeout(poll, 180);
    };
    poll();
  });
}

async function runAutoUpdateCheck({ silentIfCurrent = true } = {}) {
  if (isCheckingUpdate || !api.checkForUpdates) return true;
  isCheckingUpdate = true;

  const checkBtn = $('btnCheckUpdates');
  if (checkBtn && !silentIfCurrent) {
    checkBtn.disabled = true;
    checkBtn.classList.add('is-busy');
    checkBtn.innerHTML = `${icon('loading-02')}<span>${escapeHtml(t('settings.checkingUpdates'))}</span>`;
  }

  try {
    const info = await api.checkForUpdates({ force: !silentIfCurrent });
    if (info && info.hasUpdate) {
      pendingUpdateInfo = info;
      const navBtn = $('btnNavUpdate');
      const navLbl = $('navUpdateLabel');
      if (navBtn) navBtn.hidden = false;
      if (navLbl) navLbl.textContent = `${t('updater.navPill')} · v${info.latestVersion}`;

      appendConsoleLog('[WIPE/UPDATE]', `New release found: ${info.releaseName} (v${info.latestVersion})`);
      if (silentIfCurrent) {
        await waitUntilWelcomeCleared();
      }
      populateAndOpenUpdaterModal(info);
    } else if (!silentIfCurrent) {
      const ver = info?.currentVersion || appState.systemInfo?.appVersion || '11.1.3';
      showToast(t('updater.upToDate').replace('{ver}', ver), 'check-circle');
    }
    return true;
  } catch (err) {
    console.warn('[WIPE/UPDATE] Check error:', err);
    if (!silentIfCurrent) {
      showToast(t('updater.checkFailed').replace('{err}', err.message || 'Network error'), 'alert-triangle');
    }
    return false;
  } finally {
    isCheckingUpdate = false;
    if (checkBtn) {
      checkBtn.disabled = false;
      checkBtn.classList.remove('is-busy');
      checkBtn.innerHTML = `${icon('refresh-cw-01')}<span id="btnCheckUpdatesLabel">${escapeHtml(t('settings.checkUpdates'))}</span>`;
    }
  }
}

async function startUpdateDownloadAndInstall() {
  if (!pendingUpdateInfo || isDownloadingUpdate) return;

  // If release has no direct .exe asset attached, open release page in browser
  if (!pendingUpdateInfo.asset || !pendingUpdateInfo.asset.downloadUrl) {
    await api.openUpdateReleasePage?.(pendingUpdateInfo.releaseUrl);
    return;
  }

  isDownloadingUpdate = true;
  const progWrap = $('updaterProgressWrap');
  const progStatus = $('updaterProgressStatus');
  const progStats = $('updaterProgressStats');
  const progFill = $('updaterProgressFill');
  const confirmBtn = $('btnUpdaterConfirm');
  const laterBtn = $('btnUpdaterLater');

  if (progWrap) progWrap.hidden = false;
  if (progStatus) progStatus.textContent = t('updater.downloading');
  if (progStats) progStats.textContent = '0%';
  if (progFill) progFill.style.width = '0%';
  if (laterBtn) {
    laterBtn.disabled = false;
    laterBtn.textContent = t('updater.cancel');
  }
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.classList.add('is-busy');
    confirmBtn.innerHTML = `${icon('loading-02')}<span>${escapeHtml(t('updater.downloading'))}</span>`;
  }

  try {
    const res = await api.downloadUpdate(
      pendingUpdateInfo.asset.downloadUrl,
      pendingUpdateInfo.asset.name,
      pendingUpdateInfo.asset.size || 0
    );
    if (progStatus) progStatus.textContent = t('updater.installing');
    if (progFill) progFill.style.width = '100%';
    if (laterBtn) laterBtn.disabled = true;
    if (confirmBtn) {
      confirmBtn.innerHTML = `${icon('loading-02')}<span>${escapeHtml(t('updater.installing'))}</span>`;
    }
    appendConsoleLog('[WIPE/UPDATE]', `Launching update installer: ${res.filePath}`);
    await api.installUpdate(res.filePath);
  } catch (err) {
    isDownloadingUpdate = false;
    if (laterBtn) {
      laterBtn.disabled = false;
      laterBtn.textContent = t('updater.later');
    }
    if (progWrap) progWrap.hidden = true;
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.classList.remove('is-busy');
      confirmBtn.innerHTML = `${icon('download-01')}<span id="btnUpdaterConfirmLabel">${escapeHtml(t('updater.downloadInstall'))}</span>`;
    }
    const msg = err?.message || 'Error';
    if (/cancelled/i.test(msg)) {
      showToast(t('updater.cancelled'), 'info-circle');
    } else {
      showToast(t('updater.downloadFailed').replace('{err}', msg), 'alert-triangle');
    }
  }
}

function setupAutoUpdater() {
  $('btnNavUpdate')?.addEventListener('click', () => {
    if (pendingUpdateInfo) populateAndOpenUpdaterModal(pendingUpdateInfo);
  });

  $('btnCheckUpdates')?.addEventListener('click', () => {
    runAutoUpdateCheck({ silentIfCurrent: false });
  });

  $('settingAutoUpdate')?.addEventListener('change', (e) => {
    if (!appState.config) return;
    appState.config.autoUpdate = e.target.checked;
    api.saveConfig(appState.config);
  });

  const dismissUpdater = () => {
    if (isDownloadingUpdate) {
      api.cancelUpdateDownload?.();
      return;
    }
    closeModal('modalUpdater');
  };

  $('btnCloseUpdater')?.addEventListener('click', dismissUpdater);
  $('btnUpdaterLater')?.addEventListener('click', dismissUpdater);
  $('btnUpdaterGithub')?.addEventListener('click', () => {
    api.openUpdateReleasePage?.(pendingUpdateInfo?.releaseUrl);
  });
  $('btnUpdaterConfirm')?.addEventListener('click', startUpdateDownloadAndInstall);

  api.onUpdateProgress &&
    api.onUpdateProgress((prog) => {
      const progFill = $('updaterProgressFill');
      const progStats = $('updaterProgressStats');
      if (progFill && typeof prog.percent === 'number') {
        progFill.style.width = `${Math.max(2, prog.percent)}%`;
      }
      if (progStats) {
        const doneMb = (prog.transferredBytes / (1024 * 1024)).toFixed(1);
        const totalMb = prog.totalBytes > 0 ? (prog.totalBytes / (1024 * 1024)).toFixed(1) : '?';
        const speedMb = prog.speedBytesPerSec > 0 ? `${(prog.speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s` : '';
        progStats.textContent = `${prog.percent}% · ${doneMb} / ${totalMb} MB${speedMb ? ` · ${speedMb}` : ''}`;
      }
    });
}

// ----------------------------------------------------------------------
// Toast
// ----------------------------------------------------------------------
let toastTimer;
function showToast(msg, iconName = 'check') {
  const toast = $('toastNotification');
  const text = $('toastText');
  if (!toast || !text) return;
  text.innerText = msg;
  const iconBox = toast.querySelector('.toast__icon');
  if (iconBox) iconBox.innerHTML = icon(iconName);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}
