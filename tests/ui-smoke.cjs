const { app, BrowserWindow } = require('electron');
const path = require('path');
const assert = require('assert/strict');
const fs = require('fs');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1200, height: 780,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3 && !message.includes('Content-Security-Policy')) errors.push(message);
  });
  try {
    await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
    const result = await win.webContents.executeJavaScript(`(async () => {
      const check = (ok, message) => { if (!ok) throw new Error(message); };
      const tick = () => new Promise(resolve => setTimeout(resolve, 30));
      await tick();
      await document.fonts.ready;
      for (const family of ['Poppins', 'JetBrains Mono', 'LostInSouth']) {
        const faces = await document.fonts.load('14px "' + family + '"');
        check(faces.length > 0 && faces.every(face => face.status === 'loaded'), 'Font failed: ' + family);
      }
      check(document.querySelectorAll('.nav-item .icon').length === 9, 'Navigation icons missing');
      for (const icon of document.querySelectorAll('.icon')) {
        check(getComputedStyle(icon).maskImage !== 'none', 'Icon mask missing');
      }
      check(appState.config && appState.currentTab === 'play', 'Initial data did not load');
      check(document.querySelector('.brand-title').textContent === 'WIPE', 'Wrong branding');
      check(document.querySelector('#quickInstancesGrid .list-row'), 'Profiles missing');
      check(document.querySelector('#accountsListContainer .list-row'), 'Accounts missing');
      check(parseFloat(getComputedStyle(document.getElementById('btnLaunchGame')).borderRadius) >= 10, 'Launch corners missing');
      check(parseFloat(getComputedStyle(document.querySelector('.modal-panel')).borderRadius) >= 16, 'Dialog corners missing');
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      check(getComputedStyle(document.querySelector('.tab-view.active')).animationName === (reducedMotion ? 'none' : 'view-enter'), 'Tab motion does not respect preference');
      const checkLayout = () => {
        const rect = document.querySelector('.app-container').getBoundingClientRect();
        check(rect.x === 0 && rect.y === 0 && rect.width === innerWidth && rect.height === innerHeight, 'Window is not edge-to-edge');
        const colors = new Set(['rgb(0, 0, 0)', 'rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)', 'rgb(255, 77, 77)', 'rgb(255, 107, 107)']);
        for (const el of document.querySelectorAll('body, body *')) {
          if (!el.getClientRects().length) continue;
          const style = getComputedStyle(el);
          for (const property of ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor']) {
            check(colors.has(style[property]), el.tagName + ' has invalid ' + property + ': ' + style[property]);
          }
          check(style.backgroundImage === 'none', 'Decorative background remains');
          check(style.backdropFilter === 'none', 'Blur remains');
        }
      };
      const tabs = [...document.querySelectorAll('.nav-item[data-tab]')];
      for (const button of tabs) {
        button.click(); await tick();
        check(document.querySelectorAll('.tab-view.active').length === 1, 'Multiple active tabs');
        check(document.querySelector('.tab-view.active').id === 'view-' + button.dataset.tab, 'Tab mismatch');
        checkLayout();
      }
      switchTab('mods'); await tick();
      check(document.querySelectorAll('#modsListContainer .list-row').length === 3, 'Search rows missing');
      check(!document.querySelector('.search-field').hidden, 'Search hidden');
      check(document.getElementById('filterTextureVersion').options.length > 1, 'Texture versions missing');
      check(document.getElementById('filterShaderVersion').options.length > 1, 'Shader versions missing');
      document.querySelector('#modsListContainer button').click(); await tick();
      check(document.querySelector('#modalModDetails.open'), 'Details did not open');
      check(document.querySelector('.version-row-item'), 'Versions missing');
      checkLayout();
      document.getElementById('btnCloseModDetails').click();
      openModDependenciesModal({
        targetProject: {id: 'test', title: 'Test mod'},
        dependencies: [{ projectId: 'dep', title: 'Dependency', isInstalled: false }]
      });
      check(document.querySelector('#modDepListContainer button'), 'Dependency action missing');
      checkLayout();
      document.getElementById('btnCloseModDependencies').click();
      openNewInstanceModal();
      check(document.querySelector('#modalCreateInstance.open'), 'Create dialog missing');
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      check(!document.querySelector('#modalCreateInstance.open'), 'Escape did not close dialog');
      setLanguage('tr');
      check(document.querySelector('[data-tab="play"]').textContent === 'Oyna', 'Turkish navigation missing');
      await tick();
      check(document.querySelectorAll('.nav-item .icon').length === 9, 'Translation removed icons');
      setLanguage('en');
      switchTab('play');
      check(document.querySelector('.search-field').hidden, 'Search shown on Play');
      const savedAccounts = appState.accounts, savedInstances = appState.instances;
      const savedAccount = appState.activeAccount, savedInstance = appState.activeInstance;
      appState.accounts = []; appState.instances = [];
      appState.activeAccount = null; appState.activeInstance = null;
      renderHeroUI(); renderAccounts(); renderInstances();
      check(document.querySelector('#heroInstanceTitle').textContent === 'No profile selected', 'Empty profile state failed');
      checkLayout();
      appState.accounts = savedAccounts; appState.instances = savedInstances;
      appState.activeAccount = savedAccount; appState.activeInstance = savedInstance;
      renderHeroUI(); renderAccounts(); renderInstances();
      return { tabs: tabs.length, rows: true, dialogs: true, themePalette: true, fonts: true, icons: true, edgeToEdge: true, emptyStates: true };
    })()`);
    assert.deepEqual(errors, [], 'Renderer errors');
    const output = path.join(app.getPath('temp'), 'wipe-ui-preview');
    fs.mkdirSync(output, { recursive: true });
    for (const tab of ['play', 'mods', 'settings']) {
      await win.webContents.executeJavaScript(`switchTab('${tab}');`);
      await new Promise(resolve => setTimeout(resolve, 500));
      const image = await win.webContents.capturePage();
      assert(!image.isEmpty(), 'Empty screenshot');
      const target = path.join(output, tab + '.png');
      fs.writeFileSync(target, image.toPNG());
      console.log('Screenshot:', target);
    }
    console.log('PASS UI smoke:', JSON.stringify(result));
    app.exit(0);
  } catch (error) {
    console.error('FAIL UI smoke:', error);
    app.exit(1);
  }
});
setTimeout(() => { console.error('UI smoke timed out'); app.exit(1); }, 20000).unref();