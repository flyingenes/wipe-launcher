// One-command release: bump version -> sync website strings -> build -> GitHub Release -> push.
//   node scripts/release.js --notes-file notes.md        (bumps patch: 11.1.2 -> 11.1.3)
//   node scripts/release.js --notes "Fixed X" --no-bump  (rebuild same version; updater still detects it via build stamp)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const site = path.join(root, '..', 'wipesite');
const REPO = 'flyingenes/wipe-launcher';
const GH = fs.existsSync('C:\\Program Files\\GitHub CLI\\gh.exe') ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : 'gh';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

function run(cmd, cmdArgs, cwd = root) {
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit', shell: cmd.endsWith('.cmd') });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} failed (${r.status})`);
}
function replaceInFile(file, from, to) {
  if (!fs.existsSync(file) || from === to) return;
  const t = fs.readFileSync(file, 'utf8');
  if (t.includes(from)) fs.writeFileSync(file, t.split(from).join(to));
}

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const oldV = pkg.version;
let newV = oldV;
if (!flag('--no-bump')) {
  const [a, b, c] = oldV.split('.').map(Number);
  newV = `${a}.${b}.${c + 1}`;
  pkg.version = newV;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}
console.log(`[release] ${oldV} -> ${newV}`);

for (const f of ['src/renderer.js', 'src/i18n.js', 'src/index.html', 'README.md']) replaceInFile(path.join(root, f), oldV, newV);
for (const f of ['js/app.js', 'index.html']) replaceInFile(path.join(site, f), oldV, newV);

run('npm.cmd', ['run', 'build']);

const build = JSON.parse(fs.readFileSync(path.join(root, 'electron', 'build-info.json'), 'utf8'));
let notes = val('--notes') || '';
if (val('--notes-file')) notes = fs.readFileSync(val('--notes-file'), 'utf8');
notes = `${notes.trim()}\n\n<!-- wipe-build: ${build.builtAt} -->\n`;
const notesFile = path.join(root, 'dist', 'release-notes.md');
fs.writeFileSync(notesFile, notes);

const tag = `v${newV}`;
const setupExe = path.join(root, 'dist', `WIPE V${newV} Setup.exe`);
const portableExe = path.join(root, 'dist', `WIPE V${newV}.exe`);
const existing = spawnSync(GH, ['release', 'view', tag, '--repo', REPO], { cwd: root, stdio: 'ignore' });
if (existing.status === 0) {
  run(GH, ['release', 'upload', tag, setupExe, portableExe, '--clobber', '--repo', REPO]);
  run(GH, ['release', 'edit', tag, '--repo', REPO, '--title', `WIPE V${newV}`, '--notes-file', notesFile]);
} else {
  run(GH, ['release', 'create', tag, setupExe, portableExe, '--repo', REPO, '--title', `WIPE V${newV}`, '--notes-file', notesFile]);
}

run('git', ['add', '-A']);
spawnSync('git', ['commit', '-m', `release: ${tag}`], { cwd: root, stdio: 'inherit' });
run('git', ['push']);
if (fs.existsSync(path.join(site, '.git'))) {
  run('git', ['add', '-A'], site);
  spawnSync('git', ['commit', '-m', `chore: sync website to ${tag}`], { cwd: site, stdio: 'inherit' });
  run('git', ['push'], site);
}
console.log(`[release] done: https://github.com/${REPO}/releases/tag/${tag}`);
