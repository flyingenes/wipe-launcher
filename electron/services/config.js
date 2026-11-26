const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = path.join(os.homedir(), '.wipe');
const OLD_DATA_DIR = path.join(os.homedir(), '.rogue');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const DEFAULT_CONFIG = {
  activeAccountId: null,
  activeInstanceId: 'instance-fabric-1211',
  maxRamMb: 4096,
  minRamMb: 1024,
  customJavaPath: '',
  jvmFlags: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled',
  gameWidth: 1920,
  gameHeight: 1080,
  closeOnLaunch: false,
  autoUpdate: true,
  showSnapshots: false,
  showJoinedNotification: true,
  theme: 'dark',
};

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function getDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    if (fs.existsSync(OLD_DATA_DIR)) {
      try {
        fs.renameSync(OLD_DATA_DIR, DATA_DIR);
      } catch (e) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
    } else {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }
  return DATA_DIR;
}

function getInstancesDir() {
  const dir = path.join(getDataDir(), 'instances');
  ensureDir(dir);
  return dir;
}

function getAssetsDir() {
  const dir = path.join(getDataDir(), 'assets');
  ensureDir(dir);
  return dir;
}

function getLibrariesDir() {
  const dir = path.join(getDataDir(), 'libraries');
  ensureDir(dir);
  return dir;
}

function getVersionsDir() {
  const dir = path.join(getDataDir(), 'versions');
  ensureDir(dir);
  return dir;
}

function loadConfig() {
  ensureDir(DATA_DIR);
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      return { ...DEFAULT_CONFIG, ...data };
    } catch (e) {
      console.error('[ROGUE/CONFIG] Error reading config, falling back to defaults:', e);
    }
  }
  saveConfig(DEFAULT_CONFIG);
  return DEFAULT_CONFIG;
}

function saveConfig(cfg) {
  ensureDir(DATA_DIR);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

module.exports = {
  getDataDir,
  getInstancesDir,
  getAssetsDir,
  getLibrariesDir,
  getVersionsDir,
  loadConfig,
  saveConfig,
};
