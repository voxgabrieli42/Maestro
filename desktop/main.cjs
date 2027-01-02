const { app, BrowserWindow, protocol, session, net, Menu, shell } = require('electron');
const path = require('node:path'), { pathToFileURL } = require('node:url');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const ROOT = path.join(__dirname, 'web');
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.whenReady().then(() => {
  protocol.handle('app', r => { const f = path.normalize(path.join(ROOT, decodeURIComponent(new URL(r.url).pathname))); return f.startsWith(ROOT + path.sep) ? net.fetch(pathToFileURL(f).toString()) : new Response('', { status: 404 }); });
  const ok = (p, url) => p === 'media' && String(url).startsWith('app://');
  session.defaultSession.setPermissionRequestHandler((_, p, cb, d) => cb(ok(p, d.requestingUrl) && !(d.mediaTypes || []).includes('video')));
  session.defaultSession.setPermissionCheckHandler((_, p, o) => ok(p, o));
  Menu.setApplicationMenu(null);
  const w = new BrowserWindow({ width: 1280, height: 760, minWidth: 380, minHeight: 420, backgroundColor: '#2a211b', title: 'Partitura Viva', icon: path.join(__dirname, 'icon.png'), webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, nodeIntegration: false, backgroundThrottling: false } });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.loadURL('app://partitura/index.html');
});
app.on('window-all-closed', () => app.quit());
