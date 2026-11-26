// Gallery Service - Scan instance folders for screenshots & videos
const fs = require('fs');
const path = require('path');
const { getInstanceFolder } = require('./instances');
const { getDataDir } = require('./config');

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.bmp', '.gif', '.webp'];
const VIDEO_EXTS = ['.mp4', '.mkv', '.avi', '.webm', '.mov'];

function getGalleryItems(instanceId) {
  const instanceDir = getInstanceFolder(instanceId);
  const screenshotsDir = path.join(instanceDir, 'screenshots');
  const items = [];

  // Scan screenshots folder
  if (fs.existsSync(screenshotsDir)) {
    try {
      const files = fs.readdirSync(screenshotsDir);
      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        const fullPath = path.join(screenshotsDir, file);
        const stats = fs.statSync(fullPath);
        
        if (IMAGE_EXTS.includes(ext)) {
          items.push({
            name: file,
            path: fullPath,
            type: 'image',
            size: stats.size,
            date: stats.mtime.toISOString(),
          });
        } else if (VIDEO_EXTS.includes(ext)) {
          items.push({
            name: file,
            path: fullPath,
            type: 'video',
            size: stats.size,
            date: stats.mtime.toISOString(),
          });
        }
      }
    } catch (e) {
      console.error('[WIPE/GALLERY] Error scanning screenshots:', e);
    }
  }

  // Sort newest first
  items.sort((a, b) => new Date(b.date) - new Date(a.date));
  return items;
}

function getAllGalleryItems(instanceIds) {
  const allItems = [];
  for (const id of instanceIds) {
    const items = getGalleryItems(id);
    allItems.push(...items.map(item => ({ ...item, instanceId: id })));
  }
  allItems.sort((a, b) => new Date(b.date) - new Date(a.date));
  return allItems;
}

function openGalleryFile(filePath) {
  const dataDir = getDataDir();
  if (!filePath.startsWith(dataDir)) {
    throw new Error('Invalid file path: must be inside WIPE data directory');
  }
  const { shell } = require('electron');
  shell.openPath(filePath);
}

function openGalleryFolder(instanceId) {
  const instanceDir = getInstanceFolder(instanceId);
  const screenshotsDir = path.join(instanceDir, 'screenshots');
  if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
  const { shell } = require('electron');
  shell.openPath(screenshotsDir);
}

async function deleteGalleryItem(filePath) {
  const dataDir = getDataDir();
  if (!filePath.startsWith(dataDir)) {
    throw new Error('Invalid file path: must be inside WIPE data directory');
  }
  if (fs.existsSync(filePath)) {
    const { shell } = require('electron');
    await shell.trashItem(filePath);
    return true;
  }
  return false;
}

module.exports = { getGalleryItems, getAllGalleryItems, openGalleryFile, openGalleryFolder, deleteGalleryItem };
