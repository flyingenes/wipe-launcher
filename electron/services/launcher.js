const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { getAssetsDir, getLibrariesDir, getVersionsDir, getDataDir, loadConfig } = require('./config');
const { 
  getVersionDetails, 
  getFabricVersionDetails, 
  getQuiltVersionDetails,
  getForgeVersionDetails,
  getNeoForgeVersionDetails 
} = require('./mojang');
const { downloadFile, downloadQueue } = require('./downloader');
const { getInstanceFolder } = require('./instances');
const { resolveJavaRuntime } = require('./javaManager');
const { refreshElyTokenIfNeeded } = require('./auth');
const { ensureSkinServer } = require('./skinServer');

function isValidJarFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 50000) return false;
    const fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(4);
    fs.readSync(fd, hdr, 0, 4, 0);
    fs.closeSync(fd);
    return hdr[0] === 0x50 && hdr[1] === 0x4B;
  } catch (_) {
    return false;
  }
}

async function ensureAuthlibInjectorJar(librariesDir) {
  const authlibDir = path.join(librariesDir, 'authlib');
  if (!fs.existsSync(authlibDir)) fs.mkdirSync(authlibDir, { recursive: true });
  let authlibJar = path.join(authlibDir, 'authlib-injector.jar');

  if (!isValidJarFile(authlibJar)) {
    const bundledCandidates = [
      process.resourcesPath ? path.join(process.resourcesPath, 'authlib-injector.jar') : null,
      path.join(__dirname, '..', 'resources', 'authlib-injector.jar'),
    ].filter(Boolean);

    for (const candidate of bundledCandidates) {
      if (isValidJarFile(candidate)) {
        fs.writeFileSync(authlibJar, fs.readFileSync(candidate));
        break;
      }
    }
  }

  if (!isValidJarFile(authlibJar)) {
    const mirrors = [
      'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.5/authlib-injector-1.2.5.jar',
      'https://authlib-injector.yushi.moe/artifact/53/authlib-injector-1.2.5.jar',
      'https://bmclapi2.bangbang93.com/mirrors/authlib-injector/artifact/53/authlib-injector-1.2.5.jar',
    ];
    for (const url of mirrors) {
      try {
        if (fs.existsSync(authlibJar)) fs.unlinkSync(authlibJar);
        await downloadFile(url, authlibJar);
        if (isValidJarFile(authlibJar)) break;
      } catch (_) {}
    }
  }

  if (!isValidJarFile(authlibJar)) return null;

  // Protect against JVM native libinstrument failing on non-ASCII Windows user profile paths
  if (/[^\x00-\x7F]/.test(authlibJar) && process.platform === 'win32') {
    try {
      const publicDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'WIPE');
      if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir, { recursive: true });
      const asciiJar = path.join(publicDir, 'authlib-injector.jar');
      if (!isValidJarFile(asciiJar)) {
        fs.writeFileSync(asciiJar, fs.readFileSync(authlibJar));
      }
      if (isValidJarFile(asciiJar)) {
        authlibJar = asciiJar;
      }
    } catch (_) {}
  }

  return authlibJar;
}

function isRuleAllowed(rules) {
  if (!rules || rules.length === 0) return true;
  let allowed = false;

  for (const rule of rules) {
    const action = rule.action === 'allow';
    if (rule.os) {
      // OS name check
      if (rule.os.name && rule.os.name !== 'windows') continue;
      // Arch check — Mojang uses 'x86', 'x86_64'; Node uses 'ia32', 'x64', 'arm64'
      if (rule.os.arch) {
        const nodeArch = process.arch;
        const mojangArch = nodeArch === 'x64' ? 'x86_64'
          : nodeArch === 'ia32' ? 'x86'
          : nodeArch === 'arm64' ? 'aarch64'
          : nodeArch;
        // Accept both the canonical form and alternative spellings
        const ruleArch = rule.os.arch.toLowerCase();
        const myArch = mojangArch.toLowerCase();
        if (ruleArch !== myArch && !(ruleArch === 'x86_64' && nodeArch === 'x64') && !(ruleArch === 'x86' && nodeArch === 'ia32')) {
          continue;
        }
      }
      allowed = action;
    } else if (!rule.features) {
      allowed = action;
    }
  }

  return allowed;
}

function mavenToRelPath(name) {
  const parts = name.split(':');
  const group = parts[0];
  const artifact = parts[1];
  const version = parts[2];
  const classifier = parts.length > 3 ? parts[3] : null;

  const groupPath = group.replace(/\./g, '/');
  if (classifier) {
    return `${groupPath}/${artifact}/${version}/${artifact}-${version}-${classifier}.jar`;
  }
  return `${groupPath}/${artifact}/${version}/${artifact}-${version}.jar`;
}

/**
 * Ensures all assets, libraries, and client jar for a version are present on disk.
 */
async function prepareVersion(versionId, loaderType, loaderVersion, javaExecutable, onProgress) {
  const versionDetails = await getVersionDetails(versionId);
  const assetsDir = getAssetsDir();
  const librariesDir = getLibrariesDir();
  const versionsDir = getVersionsDir();

  const downloadTasks = [];

  // 1. Client Jar
  const clientJarPath = path.join(versionsDir, versionId, `${versionId}.jar`);
  if (versionDetails.downloads && versionDetails.downloads.client) {
    downloadTasks.push({
      url: versionDetails.downloads.client.url,
      path: clientJarPath,
      sha1: versionDetails.downloads.client.sha1,
    });
  }

  // 2. Vanilla Libraries
  const vanillaLibraryPaths = [];
  const nativeZipPaths = [];

  if (versionDetails.libraries) {
    for (const lib of versionDetails.libraries) {
      if (!isRuleAllowed(lib.rules)) continue;

      // Standard artifact
      if (lib.downloads && lib.downloads.artifact) {
        const art = lib.downloads.artifact;
        const libPath = path.join(librariesDir, art.path);
        vanillaLibraryPaths.push(libPath);
        downloadTasks.push({
          url: art.url,
          path: libPath,
          sha1: art.sha1,
        });
      }

      // Classifiers / Natives (Windows)
      if (lib.downloads && lib.downloads.classifiers) {
        const nativesKey = lib.natives && lib.natives.windows ? lib.natives.windows.replace('${arch}', '64') : 'natives-windows';
        const nativeArt = lib.downloads.classifiers[nativesKey] || lib.downloads.classifiers['natives-windows-64'] || lib.downloads.classifiers['natives-windows'];
        if (nativeArt) {
          const natPath = path.join(librariesDir, nativeArt.path);
          nativeZipPaths.push({
            zipPath: natPath,
            extractRules: lib.extract,
          });
          downloadTasks.push({
            url: nativeArt.url,
            path: natPath,
            sha1: nativeArt.sha1,
          });
        }
      }

      // Modern natives (MC 1.19+): artifact name contains 'natives-windows'
      if (!lib.downloads?.classifiers && lib.downloads?.artifact && lib.name && lib.name.includes('natives-windows')) {
        const art = lib.downloads.artifact;
        const natPath = path.join(librariesDir, art.path);
        nativeZipPaths.push({
          zipPath: natPath,
          extractRules: lib.extract || null,
        });
        // Already queued in the standard artifact section above, no need to re-queue download
      }
    }
  }

  // 3. Mod Loader Libraries (Fabric / Quilt / Forge / NeoForge)
  const loaderLibraryPaths = [];
  let loaderDetails = null;

  if (loaderType === 'fabric') {
    if (onProgress) onProgress({ status: 'Resolving Fabric loader components...' });
    try {
      loaderDetails = await getFabricVersionDetails(versionId, loaderVersion);
      if (loaderDetails && loaderDetails.libraries) {
        for (const lib of loaderDetails.libraries) {
          const relPath = mavenToRelPath(lib.name);
          const libPath = path.join(librariesDir, relPath);
          loaderLibraryPaths.push(libPath);

          const baseUrl = lib.url || 'https://maven.fabricmc.net/';
          const fullUrl = baseUrl.endsWith('/') ? `${baseUrl}${relPath}` : `${baseUrl}/${relPath}`;
          downloadTasks.push({
            url: fullUrl,
            path: libPath,
            sha1: lib.sha1 || null,
          });
        }
      }
    } catch (e) {
      console.warn('[WIPE/FABRIC] Warning: Could not resolve Fabric metadata:', e);
    }
  } else if (loaderType === 'quilt') {
    if (onProgress) onProgress({ status: 'Resolving Quilt loader components...' });
    try {
      loaderDetails = await getQuiltVersionDetails(versionId, loaderVersion);
      if (loaderDetails && loaderDetails.libraries) {
        for (const lib of loaderDetails.libraries) {
          const relPath = mavenToRelPath(lib.name);
          const libPath = path.join(librariesDir, relPath);
          loaderLibraryPaths.push(libPath);

          const baseUrl = lib.url || 'https://maven.quiltmc.org/repository/release/';
          const fullUrl = baseUrl.endsWith('/') ? `${baseUrl}${relPath}` : `${baseUrl}/${relPath}`;
          downloadTasks.push({
            url: fullUrl,
            path: libPath,
            sha1: lib.sha1 || null,
          });
        }
      }
    } catch (e) {
      console.warn('[WIPE/QUILT] Warning: Could not resolve Quilt metadata:', e);
    }
  } else if (loaderType === 'forge') {
    // Forge installer needs the vanilla client jar first - download it now
    if (downloadTasks.length > 0) {
      const clientTask = downloadTasks.find(t => t.path === clientJarPath);
      if (clientTask) {
        if (onProgress) onProgress({ status: 'Downloading vanilla client jar for Forge patching...' });
        await downloadFile(clientTask.url, clientTask.path, clientTask.sha1);
      }
    }
    if (onProgress) onProgress({ status: 'Resolving Minecraft Forge loader components...' });
    try {
      loaderDetails = await getForgeVersionDetails(versionId, loaderVersion, javaExecutable, onProgress);
      if (loaderDetails && loaderDetails.libraries) {
        for (const lib of loaderDetails.libraries) {
          if (!isRuleAllowed(lib.rules)) continue;
          if (lib.downloads && lib.downloads.artifact) {
            const art = lib.downloads.artifact;
            const libPath = path.join(librariesDir, art.path);
            loaderLibraryPaths.push(libPath);
            downloadTasks.push({
              url: art.url || `https://maven.minecraftforge.net/${art.path}`,
              path: libPath,
              sha1: art.sha1 || null,
            });
          } else if (lib.name) {
            const relPath = mavenToRelPath(lib.name);
            const libPath = path.join(librariesDir, relPath);
            loaderLibraryPaths.push(libPath);
            const baseUrl = lib.url || 'https://maven.minecraftforge.net/';
            const fullUrl = baseUrl.endsWith('/') ? `${baseUrl}${relPath}` : `${baseUrl}/${relPath}`;
            downloadTasks.push({
              url: fullUrl,
              path: libPath,
              sha1: null,
            });
          }
        }
      }
    } catch (e) {
      console.warn('[WIPE/FORGE] Warning: Could not resolve Forge metadata:', e);
    }
  } else if (loaderType === 'neoforge') {
    if (onProgress) onProgress({ status: 'Resolving NeoForge components...' });
    try {
      loaderDetails = await getNeoForgeVersionDetails(versionId, loaderVersion);
      if (loaderDetails && loaderDetails.libraries) {
        for (const lib of loaderDetails.libraries) {
          if (!isRuleAllowed(lib.rules)) continue;
          if (lib.downloads && lib.downloads.artifact) {
            const art = lib.downloads.artifact;
            const libPath = path.join(librariesDir, art.path);
            loaderLibraryPaths.push(libPath);
            downloadTasks.push({
              url: art.url || `https://maven.neoforged.net/releases/${art.path}`,
              path: libPath,
              sha1: art.sha1 || null,
            });
          } else if (lib.name) {
            const relPath = mavenToRelPath(lib.name);
            const libPath = path.join(librariesDir, relPath);
            loaderLibraryPaths.push(libPath);
            const baseUrl = lib.url || 'https://maven.neoforged.net/releases/';
            const fullUrl = baseUrl.endsWith('/') ? `${baseUrl}${relPath}` : `${baseUrl}/${relPath}`;
            downloadTasks.push({
              url: fullUrl,
              path: libPath,
              sha1: null,
            });
          }
        }
      }
    } catch (e) {
      console.warn('[WIPE/NEOFORGE] Warning: Could not resolve NeoForge metadata:', e);
    }
  }

  // 4. Asset Index
  if (versionDetails.assetIndex) {
    const assetIndexUrl = versionDetails.assetIndex.url;
    const assetIndexId = versionDetails.assetIndex.id;
    const assetIndexFile = path.join(assetsDir, 'indexes', `${assetIndexId}.json`);

    if (onProgress) onProgress({ status: 'Fetching asset index...' });
    await downloadFile(assetIndexUrl, assetIndexFile, versionDetails.assetIndex.sha1);

    const assetIndexData = JSON.parse(fs.readFileSync(assetIndexFile, 'utf8'));
    const objects = assetIndexData.objects || {};

    for (const objKey of Object.keys(objects)) {
      const hash = objects[objKey].hash;
      const subDir = hash.substring(0, 2);
      const objPath = path.join(assetsDir, 'objects', subDir, hash);
      const objUrl = `https://resources.download.minecraft.net/${subDir}/${hash}`;

      if (!fs.existsSync(objPath)) {
        downloadTasks.push({
          url: objUrl,
          path: objPath,
          sha1: hash,
        });
      }
    }
  }

  // Download all files in parallel
  if (downloadTasks.length > 0) {
    if (onProgress) onProgress({ status: `Downloading ${downloadTasks.length} required assets & libraries...`, total: downloadTasks.length });
    await downloadQueue(downloadTasks, 20, (prog) => {
      if (onProgress) onProgress({ status: `Downloading files (${prog.completed}/${prog.total})...`, ...prog });
    });
  }

  // Extract natives
  const nativesDir = path.join(versionsDir, versionId, 'natives');
  if (!fs.existsSync(nativesDir)) fs.mkdirSync(nativesDir, { recursive: true });

  for (const nat of nativeZipPaths) {
    if (fs.existsSync(nat.zipPath)) {
      try {
        const zip = new AdmZip(nat.zipPath);
        const entries = zip.getEntries();
        for (const entry of entries) {
          if (entry.isDirectory) continue;
          if (entry.entryName.startsWith('META-INF/')) continue;
          if (nat.extractRules && nat.extractRules.exclude) {
            const isExcluded = nat.extractRules.exclude.some(ex => entry.entryName.startsWith(ex));
            if (isExcluded) continue;
          }
          const outTarget = path.join(nativesDir, entry.entryName);
          const outDir = path.dirname(outTarget);
          if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
          fs.writeFileSync(outTarget, entry.getData());
        }
      } catch (e) {
        console.warn('[WIPE/NATIVES] Failed to extract native zip:', nat.zipPath, e);
      }
    }
  }

  // Order: Loader libraries (Fabric/Quilt/Forge/NeoForge) ALWAYS come FIRST before vanilla libraries
  const libraryPaths = [...loaderLibraryPaths, ...vanillaLibraryPaths];

  return {
    versionDetails,
    loaderDetails,
    fabricDetails: loaderDetails,
    clientJarPath,
    libraryPaths,
    loaderLibraryPaths,
    vanillaLibraryPaths,
    nativesDir,
    assetsDir,
  };
}

/**
 * Launches a Minecraft Instance
 */
async function launchInstance(instance, account, onLog, onProgress, onGameReady) {
  const config = loadConfig();
  const instanceFolder = getInstanceFolder(instance.id);
  const versionId = instance.gameVersion || '26.2';
  const loaderType = (instance.loaderType || 'vanilla').toLowerCase();

  if (onLog) onLog(`[WIPE/INFO] Preparing to launch instance: ${instance.name} (MC ${versionId} • ${loaderType.toUpperCase()})`);

  // Ensure instance subdirectories exist
  const modsDir = path.join(instanceFolder, 'mods');
  const resourcePacksDir = path.join(instanceFolder, 'resourcepacks');
  const shaderPacksDir = path.join(instanceFolder, 'shaderpacks');
  [instanceFolder, modsDir, resourcePacksDir, shaderPacksDir].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });

  // 1. Resolve & Auto-Provision Java Runtime
  const javaExecutable = await resolveJavaRuntime(versionId, onProgress, config.customJavaPath);
  if (onLog) onLog(`[WIPE/JAVA] Selected Java runtime: ${javaExecutable}`);

  // 2. Prepare Version and Loader files
  const prep = await prepareVersion(versionId, loaderType, instance.loaderVersion || null, javaExecutable, onProgress);
  const { versionDetails, loaderDetails, clientJarPath, libraryPaths, nativesDir, assetsDir } = prep;
  const librariesDir = getLibrariesDir();

  // 3. Build Classpath (Loader libraries ALWAYS precede vanilla libraries)
  // For Forge, patched forge-...-client.jar replaces vanilla clientJarPath
  const classpathJars = loaderType === 'forge'
    ? libraryPaths
    : [...libraryPaths, clientJarPath];
  const fullClasspath = classpathJars.filter(p => fs.existsSync(p)).join(';');

  // 4. Memory & JVM Flags
  const ramMax = instance.ramMb || config.maxRamMb || 4096;
  const ramMin = config.minRamMb || 1024;
  const customFlags = (instance.customJvmArgs || config.jvmFlags || '').split(' ').filter(Boolean);

  const jvmReplacements = {
    '${natives_directory}': nativesDir,
    '${launcher_name}': 'WIPE',
    '${launcher_version}': '11.0.0',
    '${classpath}': fullClasspath,
    '${library_directory}': librariesDir,
    '${classpath_separator}': ';',
    '${version_name}': instance.name,
    '${game_directory}': instanceFolder,
    '${game_dir}': instanceFolder,
    '${assets_root}': assetsDir,
  };

  const resolvedJvmArgs = [
    `-Xmx${ramMax}M`,
    `-Xms${ramMin}M`,
    `-Dminecraft.applet.TargetDirectory=${instanceFolder}`,
  ];

  // Specific mod loader JVM system properties
  if (loaderType === 'fabric') {
    resolvedJvmArgs.push(`-Dfabric.gameDir=${instanceFolder}`);
  } else if (loaderType === 'quilt') {
    resolvedJvmArgs.push(`-Dloader.gameDir=${instanceFolder}`);
    resolvedJvmArgs.push(`-Dquilt.gameDir=${instanceFolder}`);
  }

  // Skin & Auth integration (Ely.by OAuth direct OR local WIPE signed Yggdrasil skin server for custom/Mojang/offline skins)
  try {
    const authlibJar = await ensureAuthlibInjectorJar(librariesDir);
    if (authlibJar) {
      const useDirectEly = account.type === 'ely' && (!account.skinSource || account.skinSource === 'ely');
      if (useDirectEly) {
        await refreshElyTokenIfNeeded(account);
        resolvedJvmArgs.push(`-javaagent:${authlibJar}=https://authserver.ely.by/api/authlib-injector`);
        if (onLog) onLog(`[WIPE/SKINS] Attached Ely.by skin & session provider for ${account.username}`);
      } else {
        const localYggUrl = await ensureSkinServer();
        resolvedJvmArgs.push(`-javaagent:${authlibJar}=${localYggUrl}`);
        if (onLog) onLog(`[WIPE/SKINS] Attached WIPE skin system (${account.skinSource || 'default'}, ${account.skinModel || 'classic'})`);
      }
    }
  } catch (e) {
    console.warn('[WIPE/SKINS] Skin provider attachment warning:', e.message);
  }

  // Base Mojang JVM args
  if (versionDetails.arguments && versionDetails.arguments.jvm) {
    for (const arg of versionDetails.arguments.jvm) {
      if (typeof arg === 'string') {
        let val = arg;
        for (const [key, replacement] of Object.entries(jvmReplacements)) {
          val = val.split(key).join(replacement);
        }
        resolvedJvmArgs.push(val);
      } else if (typeof arg === 'object' && isRuleAllowed(arg.rules)) {
        const values = Array.isArray(arg.value) ? arg.value : [arg.value];
        for (let val of values) {
          for (const [key, replacement] of Object.entries(jvmReplacements)) {
            val = val.split(key).join(replacement);
          }
          resolvedJvmArgs.push(val);
        }
      }
    }
  } else {
    // Legacy fallback (1.8.9 - 1.12.2)
    resolvedJvmArgs.push(`-Djava.library.path=${nativesDir}`);
    resolvedJvmArgs.push('-cp', fullClasspath);
  }

  // Loader-specific JVM args (Forge / NeoForge modules & exports)
  if (loaderDetails && loaderDetails.arguments && loaderDetails.arguments.jvm) {
    for (const arg of loaderDetails.arguments.jvm) {
      if (typeof arg === 'string') {
        let val = arg;
        for (const [key, replacement] of Object.entries(jvmReplacements)) {
          val = val.split(key).join(replacement);
        }
        resolvedJvmArgs.push(val);
      } else if (typeof arg === 'object' && isRuleAllowed(arg.rules)) {
        const values = Array.isArray(arg.value) ? arg.value : [arg.value];
        for (let val of values) {
          for (const [key, replacement] of Object.entries(jvmReplacements)) {
            val = val.split(key).join(replacement);
          }
          resolvedJvmArgs.push(val);
        }
      }
    }
  }

  // Set Main Class
  let mainClass = versionDetails.mainClass || 'net.minecraft.client.main.Main';
  if (loaderDetails && loaderDetails.mainClass) {
    mainClass = loaderDetails.mainClass;
  }

  // Add custom JVM flags and main class
  resolvedJvmArgs.push(...customFlags);
  resolvedJvmArgs.push(mainClass);

  // 5. Game Arguments
  const cleanAccountUuid = String(account.uuid || '').replace(/-/g, '');
  const effectiveAccessToken = (account.accessToken && account.accessToken !== 'null')
    ? account.accessToken
    : crypto.createHash('md5').update('wipe-session:' + cleanAccountUuid).digest('hex');

  const gameReplacements = {
    '${auth_player_name}': account.username,
    '${version_name}': instance.name,
    '${game_directory}': instanceFolder,
    '${game_dir}': instanceFolder,
    '${assets_root}': assetsDir,
    '${assets_index_name}': versionDetails.assetIndex ? versionDetails.assetIndex.id : 'legacy',
    '${auth_uuid}': cleanAccountUuid,
    '${auth_access_token}': effectiveAccessToken,
    '${user_type}': 'mojang',
    '${version_type}': 'release',
    '${resolution_width}': String(config.gameWidth || 1920),
    '${resolution_height}': String(config.gameHeight || 1080),
    '${clientid}': cleanAccountUuid,
    '${auth_xuid}': '0',
    '${quickPlayPath}': '',
    '${quickPlaySingleplayer}': '',
    '${quickPlayMultiplayer}': '',
    '${quickPlayRealms}': '',
  };

  const resolvedGameArgs = [];

  // Base Mojang game args
  if (versionDetails.arguments && versionDetails.arguments.game) {
    for (const arg of versionDetails.arguments.game) {
      if (typeof arg === 'string') {
        let val = arg;
        for (const [key, replacement] of Object.entries(gameReplacements)) {
          val = val.split(key).join(replacement);
        }
        resolvedGameArgs.push(val);
      } else if (typeof arg === 'object' && isRuleAllowed(arg.rules)) {
        const values = Array.isArray(arg.value) ? arg.value : [arg.value];
        for (let val of values) {
          for (const [key, replacement] of Object.entries(gameReplacements)) {
            val = val.split(key).join(replacement);
          }
          resolvedGameArgs.push(val);
        }
      }
    }
  } else if (versionDetails.minecraftArguments) {
    const rawParts = versionDetails.minecraftArguments.split(' ');
    for (const part of rawParts) {
      let val = part;
      for (const [key, replacement] of Object.entries(gameReplacements)) {
        val = val.split(key).join(replacement);
      }
      resolvedGameArgs.push(val);
    }
  }

  // Loader-specific game args (Forge / NeoForge flags like --launchTarget forgeclient)
  if (loaderDetails && loaderDetails.arguments && loaderDetails.arguments.game) {
    for (const arg of loaderDetails.arguments.game) {
      if (typeof arg === 'string') {
        let val = arg;
        for (const [key, replacement] of Object.entries(gameReplacements)) {
          val = val.split(key).join(replacement);
        }
        resolvedGameArgs.push(val);
      }
    }
  }

  // Ensure gameDir is always explicitly supplied and points to the instanceFolder
  const gameDirIdx = resolvedGameArgs.indexOf('--gameDir');
  if (gameDirIdx >= 0) {
    resolvedGameArgs[gameDirIdx + 1] = instanceFolder;
  } else {
    resolvedGameArgs.push('--gameDir', instanceFolder);
  }

  const finalArgs = [...resolvedJvmArgs, ...resolvedGameArgs];

  if (onLog) {
    onLog(`[WIPE/LAUNCH] Starting Minecraft Process (${loaderType.toUpperCase()})`);
    onLog(`[WIPE/LAUNCH] Main Class: ${mainClass}`);
    onLog(`[WIPE/LAUNCH] Player: ${account.username} (${account.uuid})`);
    onLog(`[WIPE/LAUNCH] Game Directory: ${instanceFolder}`);
  }

  const child = spawn(javaExecutable, finalArgs, {
    cwd: instanceFolder,
    detached: true,
  });

  let hasNotifiedReady = false;

  child.stdout.on('data', (data) => {
    const text = data.toString('utf8');
    if (onLog) onLog(text);

    // When Minecraft initializes its window or renders, trigger the "Joined On WIPE" notification
    if (!hasNotifiedReady) {
      if (text.includes('Loading Minecraft') || text.includes('Render thread') || text.includes('LWJGL') || text.includes('Setting user') || text.includes('Backend library') || text.includes('OpenAL initialized')) {
        hasNotifiedReady = true;
        if (onGameReady) onGameReady({ account, instance });
      }
    }
  });

  child.stderr.on('data', (data) => {
    const text = data.toString('utf8');
    if (onLog) onLog(`[ERROR] ${text}`);
  });

  child.on('error', (err) => {
    if (onLog) onLog(`[WIPE/CRASH] Failed to start Java process: ${err.message}`);
  });

  child.on('close', (code) => {
    if (onLog) onLog(`[WIPE/EXIT] Minecraft game process closed with exit code: ${code}`);
  });

  // Fallback timer for game-ready notification (e.g. if logs don't include expected string)
  setTimeout(() => {
    if (!hasNotifiedReady) {
      hasNotifiedReady = true;
      if (onGameReady) onGameReady({ account, instance });
    }
  }, 15000);

  return child;
}

module.exports = {
  prepareVersion,
  launchInstance,
};
