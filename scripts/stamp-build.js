// Writes electron/build-info.json so every build has a unique identity.
// The auto updater compares this timestamp with the one published in the
// GitHub Release, so even a rebuild with the same version number is detected.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const info = { version: pkg.version, builtAt: new Date().toISOString() };
fs.writeFileSync(path.join(root, 'electron', 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
console.log('[stamp-build]', info.version, info.builtAt);
