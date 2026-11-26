const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');

function safeUnlink(filePath, cb) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlink(filePath, () => {
        if (cb) cb();
      });
      return;
    }
  } catch (e) {}
  if (cb) cb();
}

function sha1OfFile(filePath) {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex');
  } catch (e) {
    return null;
  }
}

/**
 * Downloads a single file with optional SHA-1 checksum validation.
 * Data is streamed into "<dest>.part" and only renamed to the final path once
 * the transfer completed and the checksum matched, so an interrupted download
 * can never leave a truncated file behind.
 */
function downloadFile(url, destPath, expectedSha1 = null, redirects = 0) {
  return new Promise((resolve, reject) => {
    // If file exists and SHA-1 matches, skip downloading
    if (expectedSha1 && fs.existsSync(destPath)) {
      const actual = sha1OfFile(destPath);
      if (actual && actual.toLowerCase() === expectedSha1.toLowerCase()) {
        return resolve({ path: destPath, skipped: true });
      }
    }
    if (redirects > 8) return reject(new Error(`Too many redirects for ${url}`));

    const dir = path.dirname(destPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const tmpPath = `${destPath}.part`;
    const client = url.startsWith('https') ? https : http;
    let settled = false;
    let file = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        safeUnlink(tmpPath, () => reject(err));
      };
      if (file) {
        file.on('close', cleanup);
        file.destroy();
        setTimeout(cleanup, 250); // in case 'close' already fired
      } else {
        cleanup();
      }
    };

    const request = client.get(url, {
      headers: { 'User-Agent': 'WIPE-Launcher/1.8.0 (contact@wipelauncher.local)' },
    }, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        settled = true;
        const nextUrl = new URL(response.headers.location, url).toString();
        downloadFile(nextUrl, destPath, expectedSha1, redirects + 1).then(resolve, reject);
        return;
      }

      if (response.statusCode !== 200) {
        response.resume();
        return fail(new Error(`Failed to download ${url}: HTTP ${response.statusCode}`));
      }

      const expectedLength = parseInt(response.headers['content-length'] || '0', 10);
      const hash = crypto.createHash('sha1');
      let received = 0;
      file = fs.createWriteStream(tmpPath);

      response.on('data', (chunk) => {
        received += chunk.length;
        hash.update(chunk);
      });
      response.on('aborted', () => fail(new Error(`Connection aborted while downloading ${url}`)));
      response.on('error', fail);
      file.on('error', fail);

      file.on('close', () => {
        if (settled) return;
        if (expectedLength && received !== expectedLength) {
          return fail(new Error(`Incomplete download for ${url} (${received}/${expectedLength} bytes)`));
        }
        const actualSha1 = hash.digest('hex');
        if (expectedSha1 && actualSha1.toLowerCase() !== expectedSha1.toLowerCase()) {
          return fail(new Error(`Checksum mismatch for ${path.basename(destPath)}. Expected ${expectedSha1}, got ${actualSha1}`));
        }
        try {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          fs.renameSync(tmpPath, destPath);
        } catch (e) {
          return fail(e);
        }
        settled = true;
        resolve({ path: destPath, skipped: false, sha1: actualSha1 });
      });

      response.pipe(file);
    });

    request.on('error', fail);
    request.setTimeout(35000, () => {
      request.destroy(new Error(`Download timeout for ${url}`));
    });
  });
}

/**
 * Downloads a queue of files concurrently with a limit.
 */
async function downloadQueue(tasks, concurrency = 16, onProgress = null) {
  const failedTasks = [];
  let completed = 0;
  const total = tasks.length;

  if (total === 0) return;

  let index = 0;
  const executing = [];

  const runNext = async () => {
    if (index >= tasks.length) return;
    const task = tasks[index++];
    
    try {
      await downloadFile(task.url, task.path, task.sha1);
    } catch (err) {
      console.warn(`[ROGUE/DOWNLOAD] Warning: Retrying ${task.url} once... (${err.message})`);
      try {
        await downloadFile(task.url, task.path, task.sha1);
      } catch (err2) {
        console.error(`[WIPE/DOWNLOAD] Failed to download ${task.url}:`, err2);
        failedTasks.push({ url: task.url, path: task.path, error: err2.message });
      }
    }

    completed++;
    if (onProgress) {
      onProgress({ completed, total, percent: Math.round((completed / total) * 100), currentFile: path.basename(task.path) });
    }

    return runNext();
  };

  for (let i = 0; i < Math.min(concurrency, tasks.length); i++) {
    executing.push(runNext());
  }

  await Promise.all(executing);

  if (failedTasks.length > 0) {
    console.error(`[WIPE/DOWNLOAD] ${failedTasks.length} files failed to download:`, failedTasks.map(f => f.url));
  }
}

module.exports = {
  downloadFile,
  downloadQueue,
};
