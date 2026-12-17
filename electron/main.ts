import { app, BrowserWindow, ipcMain, net, protocol, shell } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FileSaves, type SaveMetaFile } from './saves';

/**
 * Polska Farma – proces główny Electrona.
 * Gra (build Vite z dist/) jest serwowana przez własny protokół app:// – fetch map i localStorage
 * działają jak na stronie WWW, bez ograniczeń file://.
 */
app.setName('PolskaFarma');
// %APPDATA%\PolskaFarma – dane przeglądarki i zapisy w jednym, przewidywalnym miejscu
app.setPath('userData', path.join(app.getPath('appData'), 'PolskaFarma'));

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const DIST = path.join(__dirname, '..', 'dist');
const saves = new FileSaves(path.join(app.getPath('userData'), 'saves'));

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: 'Polska Farma',
    backgroundColor: '#12100a',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  // linki zewnętrzne (np. geoportal.gov.pl) w domyślnej przeglądarce
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  void win.loadURL('app://gra/index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  void app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const { pathname } = new URL(req.url);
      const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
      const file = path.normalize(path.join(DIST, rel));
      if (!file.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    });
    ipcMain.handle('saves:list', () => saves.list());
    ipcMain.handle('saves:load', (_e, slot: string) => saves.load(String(slot)));
    ipcMain.handle('saves:save', (_e, meta: SaveMetaFile, state: unknown) => saves.save(meta, state));
    ipcMain.handle('saves:delete', (_e, slot: string) => saves.delete(String(slot)));
    ipcMain.handle('app:info', () => ({
      version: app.getVersion(),
      savesDir: path.join(app.getPath('userData'), 'saves'),
    }));
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
