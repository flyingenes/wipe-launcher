const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function findSystemJavaInstallations() {
  const found = [];
  const searchDirs = [
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\BellSoft',
    'C:\\Program Files\\Amazon Corretto',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files (x86)\\Java',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Eclipse Adoptium') : null,
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.jdks') : null,
  ].filter(Boolean);

  for (const dir of searchDirs) {
    if (fs.existsSync(dir)) {
      try {
        const subdirs = fs.readdirSync(dir);
        for (const sub of subdirs) {
          const fullPath = path.join(dir, sub);
          const javaExe = path.join(fullPath, 'bin', 'javaw.exe');
          const javaFallback = path.join(fullPath, 'bin', 'java.exe');
          
          const target = fs.existsSync(javaExe) ? javaExe : (fs.existsSync(javaFallback) ? javaFallback : null);
          if (target) {
            const versionInfo = getJavaVersionInfo(target);
            found.push({
              path: target,
              folderName: sub,
              majorVersion: versionInfo.majorVersion,
              fullVersion: versionInfo.fullVersion,
              arch: versionInfo.arch,
            });
          }
        }
      } catch (err) {
        // ignore unreadable directories
      }
    }
  }

  // Check PATH java
  try {
    const defaultPath = 'javaw.exe';
    const versionInfo = getJavaVersionInfo(defaultPath);
    if (!found.some(j => j.fullVersion === versionInfo.fullVersion)) {
      found.unshift({
        path: defaultPath,
        folderName: 'Default System Java (PATH)',
        majorVersion: versionInfo.majorVersion,
        fullVersion: versionInfo.fullVersion,
        arch: versionInfo.arch,
      });
    }
  } catch (e) {
    // default PATH java not found or failed
  }

  return found;
}

function getJavaVersionInfo(javaPath) {
  try {
    const raw = execSync(`"${javaPath}" -version 2>&1`, { encoding: 'utf8', timeout: 4000 });
    let major = 8;
    const versionMatch = raw.match(/version "([^"]+)"/) || raw.match(/(\d+\.\d+[^\s]*)/);
    const fullVersion = versionMatch ? versionMatch[1] : 'Unknown';
    
    if (fullVersion !== 'Unknown') {
      const vStr = fullVersion;
      // Handle versions like '1.8.0_352', '17.0.2', '21', '25-ea'
      if (vStr.startsWith('1.')) {
        major = parseInt(vStr.split('.')[1], 10); // 1.8.x -> 8
      } else {
        major = parseInt(vStr.split(/[.\-+]/)[0], 10); // 17.0.2 -> 17, 25-ea -> 25
      }
      if (isNaN(major)) major = 8;
    }

    const is64 = raw.includes('64-Bit') || raw.includes('x86_64') || raw.includes('amd64');

    return {
      majorVersion: major,
      fullVersion,
      arch: is64 ? 'x64' : 'x86',
    };
  } catch (e) {
    return {
      majorVersion: 8,
      fullVersion: 'Java 8/Default',
      arch: 'x64',
    };
  }
}

module.exports = {
  findSystemJavaInstallations,
  getJavaVersionInfo,
};
