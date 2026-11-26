const https = require('https');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { downloadFile } = require('./downloader');
const { getInstanceFolder, loadInstances } = require('./instances');

const MODRINTH_API = 'https://api.modrinth.com/v2';
const USER_AGENT = 'WIPE-Launcher/1.8.0 (contact@wipelauncher.local)';

/** Content type -> instance sub folder */
const CONTENT_DIRS = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'datapacks',
};
const CONTENT_EXT = /\.(jar|zip)(\.disabled)?$/i;

// Shader runtimes, tried in order. Iris needs Sodium, which is pulled in as a
// required dependency automatically.
const SHADER_RUNTIMES = {
  fabric: ['iris'],
  quilt: ['iris'],
  neoforge: ['iris', 'oculus'],
  forge: ['oculus'],
};

const LOADER_NAMES = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: 'Vanilla' };
const loaderName = (l) => LOADER_NAMES[l] || l;

// ----------------------------------------------------------------------
// HTTP (using global.fetch for HTTP/2 & Cloudflare connection pooling)
// ----------------------------------------------------------------------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function requestJsonOnce(method, url, body) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (res.status === 404) {
      const err = new Error('Not found on Modrinth');
      err.status = 404;
      throw err;
    }

    if (!res.ok) {
      const err = new Error(`Modrinth API request failed: HTTP ${res.status}`);
      err.status = res.status;
      err.retry = res.status === 429 || res.status >= 500;
      const retryHeader = res.headers.get('retry-after') || res.headers.get('x-ratelimit-reset');
      err.retryAfter = retryHeader ? parseInt(retryHeader, 10) : 0;
      throw err;
    }

    return await res.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Modrinth request timed out');
      timeoutErr.retry = true;
      throw timeoutErr;
    }
    // Network drops/connection resets are retryable
    err.retry = true;
    throw err;
  }
}

async function requestJson(method, url, body, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await requestJsonOnce(method, url, body);
    } catch (e) {
      lastErr = e;
      if (!e.retry || i === attempts - 1) break;
      const delay = e.retryAfter ? Math.min(e.retryAfter, 10) * 1000 : 500 * (i + 1);
      await wait(delay);
    }
  }
  throw lastErr;
}

const fetchJson = (url) => requestJson('GET', url);

// ----------------------------------------------------------------------
// Search / details
// ----------------------------------------------------------------------

/**
 * Searches Modrinth for projects matching query, projectType, loader, version, and facets.
 * For shaders and resource packs, automatically falls back to full catalog if version
 * filtering returns 0 or limited hits.
 */
async function searchModrinth({ query = '', projectType = 'mod', loader = '', version = '', limit = 40, offset = 0, index = 'downloads' }) {
  const type = CONTENT_DIRS[projectType] ? projectType : 'mod';
  const facets = [[`project_type:${type}`]];
  
  // Loader facet only makes sense for mods
  if (type === 'mod' && loader && loader !== 'all' && loader !== 'vanilla') {
    const l = loader.toLowerCase();
    if (l === 'quilt') facets.push(['categories:quilt', 'categories:fabric']);
    else facets.push([`categories:${l}`]);
  }

  // Version facet
  if (version && version !== 'all') {
    facets.push([`versions:${version}`]);
  }

  const params = new URLSearchParams({
    query: query || '',
    limit: String(limit),
    offset: String(offset),
    index: index || 'downloads',
    facets: JSON.stringify(facets),
  });

  try {
    let data = await fetchJson(`${MODRINTH_API}/search?${params.toString()}`);
    
    // Fallback logic: for shaders and resourcepacks (or any query that returned 0 hits due to strict versioning),
    // broaden the search without the strict version facet so users always see available content.
    if ((!data.hits || data.hits.length === 0) && (type !== 'mod' || !query) && version && version !== 'all') {
      const fallbackFacets = [[`project_type:${type}`]];
      if (type === 'mod' && loader && loader !== 'all' && loader !== 'vanilla') {
        const l = loader.toLowerCase();
        if (l === 'quilt') fallbackFacets.push(['categories:quilt', 'categories:fabric']);
        else fallbackFacets.push([`categories:${l}`]);
      }
      params.set('facets', JSON.stringify(fallbackFacets));
      data = await fetchJson(`${MODRINTH_API}/search?${params.toString()}`);
    }

    return (data.hits || []).map((hit) => ({
      id: hit.project_id,
      slug: hit.slug,
      title: hit.title,
      description: hit.description,
      categories: hit.categories,
      displayCategories: hit.display_categories,
      clientSide: hit.client_side,
      serverSide: hit.server_side,
      projectType: hit.project_type,
      downloads: hit.downloads,
      iconUrl: hit.icon_url,
      featuredImage: hit.featured_gallery || (hit.gallery && hit.gallery[0]) || null,
      author: hit.author,
      latestVersion: hit.latest_version,
      versions: hit.versions,
    }));
  } catch (e) {
    console.error('[WIPE/MODRINTH] Search error:', e.message);
    throw new Error(`Could not reach Modrinth (${e.message})`);
  }
}

/**
 * Fetches single project info and all available versions
 */
async function getProjectDetails(projectId) {
  const [project, versions] = await Promise.all([
    fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectId)}`),
    fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectId)}/version`),
  ]);
  return { project, versions: Array.isArray(versions) ? versions : [] };
}

// ----------------------------------------------------------------------
// Compatibility
// ----------------------------------------------------------------------
function getInstance(instanceId) {
  const inst = loadInstances().find((i) => i.id === instanceId);
  if (!inst) throw new Error('The selected version/profile no longer exists.');
  return inst;
}

function instanceLoader(inst) {
  return (inst.loaderType || 'vanilla').toLowerCase();
}

/** Loaders whose mod builds can run on the given instance, in preference order. */
function acceptedModLoaders(loader, gameVersion) {
  switch (loader) {
    case 'fabric': return ['fabric'];
    case 'quilt': return ['quilt', 'fabric'];
    case 'forge': return ['forge'];
    // NeoForge 1.20.1 is a Forge fork and still loads Forge mods; later versions do not.
    case 'neoforge': return gameVersion === '1.20.1' ? ['neoforge', 'forge'] : ['neoforge'];
    default: return [];
  }
}

const TYPE_RANK = { release: 0, beta: 1, alpha: 2 };

/** Sorts newest stable first, preferring the instance's own loader over fallbacks. */
function rankVersions(versions, gameVersion, loaders) {
  const score = (v) => {
    const exact = gameVersion && (v.game_versions || []).includes(gameVersion) ? 0 : 1;
    const li = loaders && loaders.length
      ? Math.min(...(v.loaders || []).map((l) => {
        const i = loaders.indexOf(l.toLowerCase());
        return i === -1 ? 99 : i;
      }), 99)
      : 0;
    return [exact, li, TYPE_RANK[v.version_type] ?? 3, -Date.parse(v.date_published || 0)];
  };
  return [...versions].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return 0;
  });
}

function isVersionCompatible(v, type, inst) {
  const gameOk = !inst.gameVersion || (v.game_versions || []).includes(inst.gameVersion);
  if (type !== 'mod') return gameOk;
  const accepted = acceptedModLoaders(instanceLoader(inst), inst.gameVersion);
  const loaderOk = (v.loaders || []).some((l) => accepted.includes(l.toLowerCase()));
  return gameOk && loaderOk;
}

/**
 * Resolves the exact Modrinth version to install for an instance.
 * Mods are strictly matched on game version AND loader: if no build exists we
 * fail with a clear message instead of silently downloading the wrong file.
 * Resource packs / shaders are mostly version-agnostic, so they fall back to
 * the newest release (flagged as not verified for this version).
 */
async function resolveVersion(project, type, inst, explicitVersion = null) {
  const pid = project.id;

  if (explicitVersion) {
    let version = null;
    try {
      version = await fetchJson(`${MODRINTH_API}/version/${encodeURIComponent(explicitVersion)}`);
      if (version.project_id !== pid) version = null;
    } catch (_) { /* may be a version number instead of an id */ }
    if (!version) {
      const all = await fetchJson(`${MODRINTH_API}/project/${pid}/version`);
      version = all.find((v) => v.version_number === explicitVersion && isVersionCompatible(v, type, inst))
        || all.find((v) => v.version_number === explicitVersion);
    }
    if (!version) throw new Error(`Version ${explicitVersion} of ${project.title} was not found.`);
    return { version, compatible: isVersionCompatible(version, type, inst) };
  }

  const params = new URLSearchParams();
  let loaders = null;
  if (type === 'mod') {
    loaders = acceptedModLoaders(instanceLoader(inst), inst.gameVersion);
    params.set('loaders', JSON.stringify(loaders));
  }
  if (inst.gameVersion) params.set('game_versions', JSON.stringify([inst.gameVersion]));

  const matches = await fetchJson(`${MODRINTH_API}/project/${pid}/version?${params.toString()}`);
  if (Array.isArray(matches) && matches.length) {
    return { version: rankVersions(matches, inst.gameVersion, loaders)[0], compatible: true };
  }

  if (type === 'mod') {
    throw new Error(`${project.title} has no ${loaderName(instanceLoader(inst))} build for Minecraft ${inst.gameVersion}.`);
  }

  const all = await fetchJson(`${MODRINTH_API}/project/${pid}/version`);
  if (!Array.isArray(all) || !all.length) throw new Error(`${project.title} has no downloadable files.`);
  return { version: rankVersions(all, null, null)[0], compatible: false };
}

// ----------------------------------------------------------------------
// Installed content tracking
// ----------------------------------------------------------------------
const hashCache = new Map(); // fullPath -> { size, mtimeMs, sha1 }

function sha1Cached(fullPath) {
  const st = fs.statSync(fullPath);
  const hit = hashCache.get(fullPath);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.sha1;
  const sha1 = crypto.createHash('sha1').update(fs.readFileSync(fullPath)).digest('hex');
  hashCache.set(fullPath, { size: st.size, mtimeMs: st.mtimeMs, sha1 });
  return sha1;
}

function manifestPath(instanceFolder) {
  return path.join(instanceFolder, '.wipe', 'content.json');
}

function readManifest(instanceFolder) {
  try {
    const data = JSON.parse(fs.readFileSync(manifestPath(instanceFolder), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch (_) {
    return {};
  }
}

function writeManifest(instanceFolder, manifest) {
  const p = manifestPath(instanceFolder);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(manifest, null, 2), 'utf8');
}

/**
 * Builds { projectId: { versionId, type, filename, dir } } for an instance by
 * hashing every file in mods/resourcepacks/shaderpacks and asking Modrinth
 * which project it belongs to. Catches manually added files too, so required
 * dependencies are never downloaded twice and old versions can be replaced.
 */
async function scanInstalled(instanceFolder) {
  const files = [];
  for (const [type, dir] of Object.entries(CONTENT_DIRS)) {
    const full = path.join(instanceFolder, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full)) {
      if (!CONTENT_EXT.test(name)) continue;
      const fullPath = path.join(full, name);
      try {
        if (!fs.statSync(fullPath).isFile()) continue;
        files.push({ type, dir, filename: name, fullPath, sha1: sha1Cached(fullPath) });
      } catch (_) { /* unreadable file */ }
    }
  }

  const installed = {};
  const manifest = readManifest(instanceFolder);

  // Manifest first (works offline)
  for (const [projectId, entry] of Object.entries(manifest)) {
    const f = files.find((x) => x.dir === CONTENT_DIRS[entry.type] && (x.filename === entry.filename || x.filename === `${entry.filename}.disabled`));
    if (f) installed[projectId] = { versionId: entry.versionId, type: entry.type, filename: f.filename, dir: f.dir };
  }

  const unknown = files.filter((f) => !Object.values(installed).some((i) => i.dir === f.dir && i.filename === f.filename));
  if (unknown.length) {
    try {
      const byHash = await requestJson('POST', `${MODRINTH_API}/version_files`, {
        hashes: unknown.map((f) => f.sha1),
        algorithm: 'sha1',
      }, 2);
      for (const f of unknown) {
        const v = byHash && byHash[f.sha1];
        if (v && v.project_id && !installed[v.project_id]) {
          installed[v.project_id] = { versionId: v.id, type: f.type, filename: f.filename, dir: f.dir };
        }
      }
    } catch (e) {
      console.warn('[WIPE/MODRINTH] Could not identify installed files:', e.message);
    }
  }
  return installed;
}

async function getInstalledContent(instanceId) {
  getInstance(instanceId);
  const installed = await scanInstalled(getInstanceFolder(instanceId));
  const out = {};
  for (const [pid, e] of Object.entries(installed)) out[pid] = { versionId: e.versionId, type: e.type, filename: e.filename };
  return out;
}

// ----------------------------------------------------------------------
// Install
// ----------------------------------------------------------------------
const instanceLocks = new Map();

/** Serialises installs per instance so parallel clicks cannot corrupt files. */
function withInstanceLock(instanceId, fn) {
  const prev = instanceLocks.get(instanceId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  instanceLocks.set(instanceId, next.catch(() => {}));
  return next;
}

async function downloadWithRetry(url, dest, sha1, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await downloadFile(url, dest, sha1);
    } catch (e) {
      lastErr = e;
      console.warn(`[WIPE/MODRINTH] Download attempt ${i + 1} failed: ${e.message}`);
      await wait(700 * (i + 1));
    }
  }
  throw lastErr;
}

async function installOne(ctx, projectRef, explicitVersion = null, isDependency = false) {
  const project = await fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectRef)}`);
  if (ctx.visited.has(project.id)) return null;
  ctx.visited.add(project.id);

  const type = project.project_type;
  if (!CONTENT_DIRS[type]) {
    throw new Error(`${project.title} is a ${type}; only mods, resource packs and shaders can be installed here.`);
  }
  const loader = instanceLoader(ctx.inst);
  if (type === 'mod' && loader === 'vanilla') {
    throw new Error(`${project.title} is a mod. Vanilla versions cannot load mods - create a Fabric, Forge, NeoForge or Quilt version.`);
  }

  const existing = ctx.installed[project.id];
  // Dependencies that are already present in any version are left untouched.
  if (isDependency && existing) return null;

  const { version, compatible } = await resolveVersion(project, type, ctx.inst, explicitVersion);
  const file = (version.files || []).find((f) => f.primary) || (version.files || [])[0];
  if (!file) throw new Error(`${project.title} ${version.version_number} has no downloadable file.`);

  const dir = CONTENT_DIRS[type];
  const targetDir = path.join(ctx.folder, dir);
  fs.mkdirSync(targetDir, { recursive: true });
  const destPath = path.join(targetDir, file.filename);

  let alreadyInstalled = false;
  if (existing && existing.versionId === version.id && fs.existsSync(path.join(ctx.folder, existing.dir, existing.filename))) {
    alreadyInstalled = true;
  } else {
    await downloadWithRetry(file.url, destPath, file.hashes && file.hashes.sha1);
    // Replace the previous version of the same project (prevents duplicate-mod crashes)
    if (existing && !(existing.dir === dir && existing.filename === file.filename)) {
      for (const name of [existing.filename, `${existing.filename}.disabled`]) {
        const old = path.join(ctx.folder, existing.dir, name);
        try { if (fs.existsSync(old)) fs.unlinkSync(old); } catch (e) { console.warn('[WIPE/MODRINTH] Could not remove old file:', e.message); }
      }
    }
    ctx.installed[project.id] = { versionId: version.id, type, filename: file.filename, dir };
    ctx.manifest[project.id] = {
      versionId: version.id,
      versionNumber: version.version_number,
      filename: file.filename,
      type,
      title: project.title,
      installedAt: new Date().toISOString(),
    };
    writeManifest(ctx.folder, ctx.manifest);
  }

  const result = {
    projectId: project.id,
    title: project.title,
    projectType: type,
    filename: file.filename,
    versionNumber: version.version_number,
    gameVersions: version.game_versions,
    loaders: version.loaders,
    compatible,
    alreadyInstalled,
  };

  // Required dependencies (resolved for this instance, not pinned blindly)
  for (const dep of (version.dependencies || []).filter((d) => d.dependency_type === 'required')) {
    let depProject = dep.project_id;
    try {
      if (!depProject && dep.version_id) {
        const v = await fetchJson(`${MODRINTH_API}/version/${dep.version_id}`);
        depProject = v.project_id;
      }
      if (!depProject || ctx.installed[depProject] || ctx.visited.has(depProject)) continue;
      const depResult = await installOne(ctx, depProject, null, true);
      if (depResult) ctx.dependencies.push(depResult);
    } catch (e) {
      ctx.warnings.push(`Required dependency could not be installed: ${e.message}`);
    }
  }

  return result;
}

/**
 * Shader packs need a shader runtime mod (Iris / Oculus). Installs it if missing.
 */
async function ensureShaderRuntime(ctx) {
  const loader = instanceLoader(ctx.inst);
  const candidates = SHADER_RUNTIMES[loader];
  if (!candidates) {
    ctx.warnings.push('Shader packs need a Fabric, Quilt, Forge or NeoForge version with Iris/Oculus. Vanilla cannot load them.');
    return;
  }
  for (const slug of candidates) {
    try {
      const project = await fetchJson(`${MODRINTH_API}/project/${slug}`);
      if (ctx.installed[project.id]) return;
    } catch (_) { /* try next */ }
  }
  let lastErr = null;
  for (const slug of candidates) {
    try {
      const res = await installOne(ctx, slug, null, true);
      if (res) ctx.dependencies.push(res);
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) ctx.warnings.push(`Shader runtime could not be installed automatically: ${lastErr.message}`);
}

/**
 * Installs a Modrinth project (mod / resource pack / shader) into an instance,
 * together with its required dependencies. Returns a summary for the UI.
 */
function installModrinthProject(instanceId, projectId, versionId = null) {
  return withInstanceLock(instanceId, async () => {
    const inst = getInstance(instanceId);
    const folder = getInstanceFolder(instanceId);
    const ctx = {
      inst,
      folder,
      manifest: readManifest(folder),
      installed: await scanInstalled(folder),
      visited: new Set(),
      dependencies: [],
      warnings: [],
    };

    const main = await installOne(ctx, projectId, versionId || null, false);
    if (!main) throw new Error('Nothing to install.');
    if (main.projectType === 'shader') await ensureShaderRuntime(ctx);
    if (!main.compatible) {
      ctx.warnings.unshift(main.projectType === 'mod'
        ? `${main.title} ${main.versionNumber} is not made for ${loaderName(instanceLoader(inst))} ${inst.gameVersion}; it may crash the game.`
        : `${main.title} does not list Minecraft ${inst.gameVersion}; it may still work.`);
    }

    console.log(`[WIPE/MODRINTH] Installed ${main.filename} (+${ctx.dependencies.length} deps) into ${instanceId}`);
    return {
      ...main,
      destPath: path.join(folder, CONTENT_DIRS[main.projectType], main.filename),
      dependencies: ctx.dependencies.map((d) => ({ title: d.title, filename: d.filename, versionNumber: d.versionNumber })),
      warnings: ctx.warnings,
    };
  });
}

/**
 * Reports the version that would be installed and which required
 * dependencies are still missing (kept for API compatibility).
 */
async function checkModDependencies(instanceId, projectId, versionId = null) {
  const inst = getInstance(instanceId);
  const folder = getInstanceFolder(instanceId);
  const project = await fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectId)}`);
  const targetProject = { id: project.id, slug: project.slug, title: project.title, iconUrl: project.icon_url, description: project.description };
  let resolved;
  try {
    resolved = await resolveVersion(project, project.project_type, inst, versionId);
  } catch (e) {
    return { hasDependencies: false, hasUninstalledDependencies: false, targetProject, targetVersion: null, dependencies: [], error: e.message };
  }
  const { version } = resolved;
  const installed = await scanInstalled(folder);
  const ids = [];
  for (const d of (version.dependencies || []).filter((x) => x.dependency_type === 'required')) {
    if (d.project_id) ids.push(d.project_id);
    else if (d.version_id) {
      try { ids.push((await fetchJson(`${MODRINTH_API}/version/${d.version_id}`)).project_id); } catch (_) { /* skip */ }
    }
  }
  let projects = [];
  if (ids.length) {
    try {
      projects = await fetchJson(`${MODRINTH_API}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
    } catch (_) { /* ignore */ }
  }
  const dependencies = ids.map((id) => {
    const p = projects.find((x) => x.id === id) || {};
    return { projectId: id, slug: p.slug || id, title: p.title || id, description: p.description || '', iconUrl: p.icon_url || null, dependencyType: 'required', isInstalled: !!installed[id] };
  });
  const file = (version.files || []).find((f) => f.primary) || (version.files || [])[0];
  return {
    hasDependencies: dependencies.length > 0,
    hasUninstalledDependencies: dependencies.some((d) => !d.isInstalled),
    targetProject,
    targetVersion: {
      id: version.id,
      versionNumber: version.version_number,
      gameVersions: version.game_versions,
      loaders: version.loaders,
      filename: file ? file.filename : '',
    },
    dependencies,
  };
}

module.exports = {
  searchModrinth,
  getProjectDetails,
  checkModDependencies,
  installModrinthProject,
  getInstalledContent,
};
