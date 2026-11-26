// Discord Rich Presence Service for WIPE Launcher
let rpcClient = null;
let isConnected = false;

// Discord Application ID - Create one at https://discord.com/developers/applications
// Set the application name to "WIPE" so it shows "Playing WIPE" in Discord
const CLIENT_ID = '1541362034120335470';

async function initDiscordRPC() {
  try {
    const DiscordRPC = require('discord-rpc');
    DiscordRPC.register(CLIENT_ID);
    rpcClient = new DiscordRPC.Client({ transport: 'ipc' });

    rpcClient.on('ready', () => {
      isConnected = true;
      console.log('[WIPE/DISCORD] Rich Presence connected.');
    });

    rpcClient.on('disconnected', () => {
      isConnected = false;
      console.log('[WIPE/DISCORD] Rich Presence disconnected.');
    });

    await rpcClient.login({ clientId: CLIENT_ID }).catch(() => {
      console.log('[WIPE/DISCORD] Could not connect to Discord (not running?).');
    });
  } catch (err) {
    console.log('[WIPE/DISCORD] discord-rpc not available:', err.message);
  }
}

function setPlayingPresence(instance, account) {
  if (!rpcClient || !isConnected) return;
  try {
    const loaderText = instance.loaderType && instance.loaderType !== 'vanilla'
      ? instance.loaderType.charAt(0).toUpperCase() + instance.loaderType.slice(1)
      : 'Vanilla';

    rpcClient.setActivity({
      details: `Playing Minecraft ${instance.gameVersion}`,
      state: `${loaderText} • ${instance.name}`,
      startTimestamp: Date.now(),
      largeImageKey: 'wipe_logo',
      largeImageText: 'WIPE Launcher',
      smallImageKey: 'minecraft',
      smallImageText: `MC ${instance.gameVersion}`,
      instance: false,
    });
    console.log('[WIPE/DISCORD] Presence set: Playing', instance.name);
  } catch (err) {
    console.warn('[WIPE/DISCORD] Failed to set presence:', err.message);
  }
}

function setIdlePresence() {
  if (!rpcClient || !isConnected) return;
  try {
    rpcClient.setActivity({
      details: 'In the Launcher',
      state: 'Browsing mods & instances',
      largeImageKey: 'wipe_logo',
      largeImageText: 'WIPE Launcher',
      instance: false,
    });
  } catch (err) {
    console.warn('[WIPE/DISCORD] Failed to set idle presence:', err.message);
  }
}

function clearPresence() {
  if (!rpcClient || !isConnected) return;
  try {
    rpcClient.clearActivity();
  } catch (err) {
    console.warn('[WIPE/DISCORD] Failed to clear presence:', err.message);
  }
}

function destroyDiscordRPC() {
  if (rpcClient) {
    try { rpcClient.destroy(); } catch (e) { /* ignore */ }
    rpcClient = null;
    isConnected = false;
  }
}

module.exports = { initDiscordRPC, setPlayingPresence, setIdlePresence, clearPresence, destroyDiscordRPC };
