const fs = require('fs');
const path = require('path');
const { getInstancesDir, getDataDir } = require('./config');

const INSTANCES_INDEX = path.join(getDataDir(), 'instances.json');

const DEFAULT_INSTANCES = [
  {
    id: 'Fabric 1.20.1',
    name: 'Fabric 1.20.1',
    description: 'High-performance Fabric 1.20.1 profile with maximum mod compatibility.',
    gameVersion: '1.20.1',
    loaderType: 'fabric',
    loaderVersion: '',
    icon: 'zap',
    ramMb: 4096,
    customJvmArgs: '',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'instance-fabric-1211',
    name: 'Fabric 1.21.1',
    gameVersion: '1.21.1',
    loaderType: 'fabric',
    loaderVersion: '0.16.14',
    ramMb: 4096,
    description: 'Default Fabric instance',
  }
];

function sanitizeFolderName(name) {
  return (name || 'profile').replace(/[<>:"/\\|?*]/g, '_').trim();
}

function getInstanceFolder(instanceId) {
  const safeName = sanitizeFolderName(instanceId);
  const dir = path.join(getInstancesDir(), safeName);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const modsDir = path.join(dir, 'mods');
  const resourcepacksDir = path.join(dir, 'resourcepacks');
  const shaderpacksDir = path.join(dir, 'shaderpacks');
  const savesDir = path.join(dir, 'saves');
  
  if (!fs.existsSync(modsDir)) fs.mkdirSync(modsDir, { recursive: true });
  if (!fs.existsSync(resourcepacksDir)) fs.mkdirSync(resourcepacksDir, { recursive: true });
  if (!fs.existsSync(shaderpacksDir)) fs.mkdirSync(shaderpacksDir, { recursive: true });
  if (!fs.existsSync(savesDir)) fs.mkdirSync(savesDir, { recursive: true });

  return dir;
}

function loadInstances() {
  if (fs.existsSync(INSTANCES_INDEX)) {
    try {
      const data = JSON.parse(fs.readFileSync(INSTANCES_INDEX, 'utf8'));
      if (Array.isArray(data) && data.length > 0) {
        // Filter out old legacy dummy instances if present
        const cleaned = data.filter(inst => inst.id !== 'instance-pvp' && inst.id !== 'instance-vanilla-latest');
        if (cleaned.length > 0) {
          return cleaned;
        }
      }
    } catch (e) {
      console.error('[WIPE/INSTANCES] Error loading instances index:', e);
    }
  }

  saveInstances(DEFAULT_INSTANCES);
  return DEFAULT_INSTANCES;
}

function saveInstances(instances) {
  fs.writeFileSync(INSTANCES_INDEX, JSON.stringify(instances, null, 2), 'utf8');
}

function createInstance({ name, gameVersion, loaderType = 'fabric', loaderVersion = '', ramMb = 4096, icon = 'box', description = '' }) {
  const cleanName = (name || `${loaderType.toUpperCase()} ${gameVersion}`).trim();
  const baseId = sanitizeFolderName(cleanName);
  
  const instances = loadInstances();
  let id = baseId;
  let counter = 1;
  while (instances.some(i => i.id === id)) {
    id = `${baseId}-${counter++}`;
  }

  const newInst = {
    id,
    name: cleanName,
    description: description || `${loaderType.toUpperCase()} ${gameVersion} profile`,
    gameVersion,
    loaderType,
    loaderVersion,
    icon,
    ramMb: parseInt(ramMb, 10) || 4096,
    customJvmArgs: '',
    createdAt: new Date().toISOString(),
  };

  getInstanceFolder(id);
  instances.push(newInst);
  saveInstances(instances);
  return newInst;
}

function deleteInstance(instanceId) {
  let instances = loadInstances();
  instances = instances.filter(i => i.id !== instanceId);
  if (instances.length === 0) {
    instances = [...DEFAULT_INSTANCES];
  }
  saveInstances(instances);

  const folder = getInstanceFolder(instanceId);
  if (fs.existsSync(folder)) {
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch (e) {
      console.warn('[WIPE/INSTANCES] Could not delete instance folder:', e);
    }
  }
  return instances;
}

function getInstalledMods(instanceId) {
  const modsDir = path.join(getInstanceFolder(instanceId), 'mods');
  if (!fs.existsSync(modsDir)) return [];

  try {
    const files = fs.readdirSync(modsDir);
    return files
      .filter(f => f.endsWith('.jar') || f.endsWith('.jar.disabled') || f.endsWith('.zip'))
      .map(f => {
        const fullPath = path.join(modsDir, f);
        let stats;
        try { stats = fs.statSync(fullPath); } catch (e) { return null; }
        const isEnabled = !f.endsWith('.disabled');
        const displayName = f
          .replace('.jar.disabled', '')
          .replace('.jar', '')
          .replace('.zip', '');
        return {
          fileName: f,
          displayName,
          sizeBytes: stats.size,
          isEnabled,
          path: fullPath,
        };
      })
      .filter(Boolean);
  } catch (e) {
    console.error('[WIPE/INSTANCES] Error reading installed mods:', e);
    return [];
  }
}


function toggleMod(instanceId, fileName) {
  const modsDir = path.join(getInstanceFolder(instanceId), 'mods');
  const src = path.join(modsDir, fileName);
  if (!fs.existsSync(src)) return false;

  let dest;
  if (fileName.endsWith('.jar.disabled')) {
    dest = path.join(modsDir, fileName.replace('.jar.disabled', '.jar'));
  } else if (fileName.endsWith('.jar')) {
    dest = path.join(modsDir, `${fileName}.disabled`);
  } else {
    return false;
  }

  fs.renameSync(src, dest);
  return true;
}

module.exports = {
  loadInstances,
  saveInstances,
  createInstance,
  deleteInstance,
  getInstanceFolder,
  getInstalledMods,
  toggleMod,
  DEFAULT_INSTANCES,
};
