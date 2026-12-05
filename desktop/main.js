'use strict';

const { app, Tray, Menu, BrowserWindow, ipcMain, shell, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const APP_DIR = path.join(__dirname, '..');
const PORT = process.env.TAILSHARE_PORT || '5390';
const STATE_DIR = process.env.TAILSHARE_STATE_DIR || path.join(require('os').homedir(), '.local', 'state', 'tailshare');
const PID_FILE = path.join(STATE_DIR, `tailshare-${PORT}.pid`);
const LOG_FILE = path.join(STATE_DIR, `tailshare-${PORT}.log`);
const BASE_URL = `http://localhost:${PORT}`;

fs.mkdirSync(STATE_DIR, { recursive: true });

let tray = null;
let popup = null;

function readPid() {
  try {
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
    return Number.isFinite(pid) ? pid : null;
  } catch {
    return null;
  }
}

function isRunning() {
  const pid = readPid();
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// Spawns the real tailshare server as an independent child process — using
// the same pid/log file convention bin/tailshare uses on disk, so `tailshare
// status`/`down` run from a terminal see (and can manage) a server this tray
// app started, and vice versa.
function startServer() {
  if (isRunning()) return;
  const logFd = fs.openSync(LOG_FILE, 'a');
  const child = spawn(process.execPath, [path.join(APP_DIR, 'server.js')], {
    cwd: APP_DIR,
    env: { ...process.env, PORT, ELECTRON_RUN_AS_NODE: '1' },
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
}

function stopServer() {
  const pid = readPid();
  if (!pid) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // already gone
  }
  try {
    fs.unlinkSync(PID_FILE);
  } catch {
    // already gone
  }
}

async function fetchConnectInfo() {
  try {
    const res = await fetch(`${BASE_URL}/api/connect-info`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getState() {
  const running = isRunning();
  const info = running ? await fetchConnectInfo() : null;
  const addresses = info?.addresses || [];
  return {
    running,
    port: PORT,
    addresses,
    primaryUrl: addresses[0]?.url || null,
    androidApkUrl: info?.androidApkUrl || null,
  };
}

function createPopup() {
  const win = new BrowserWindow({
    width: 300,
    height: 420,
    show: false,
    frame: false,
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // 'toolbar' sets the X11 _NET_WM_WINDOW_TYPE_TOOLBAR hint on Linux,
    // which most window managers — tiling ones (Hyprland, i3, sway)
    // included — auto-float rather than tiling into the layout. Without
    // this, the popup can "work" (show() succeeds, no error) while
    // actually being invisible, tiled behind/alongside other windows.
    ...(process.platform === 'linux' ? { type: 'toolbar' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'popup.html'));
  // Hide-on-blur means "dismiss when the user clicks elsewhere" on macOS/
  // Windows, where it's reliable UX. On Linux it's a trap: most window
  // managers (Hyprland, i3, sway, bspwm, ...) default to focus-follows-mouse,
  // so blur fires the instant the cursor merely drifts off the window —
  // closing it before you can even read the QR code. Only wire it up where
  // it behaves as intended.
  if (process.platform !== 'linux') {
    win.on('blur', () => win.hide());
  }
  // If the window is ever actually closed/destroyed — rather than just
  // hidden, e.g. via a window manager's close/kill action — drop our
  // reference so togglePopup() recreates a fresh one next time instead of
  // calling methods on a destroyed BrowserWindow (which throws).
  win.on('closed', () => {
    if (popup === win) popup = null;
  });
  return win;
}

// On a multi-monitor Hyprland setup, the tray icon (and so the cursor, right
// after clicking it) can sit on a completely different monitor than the one
// the user is actually working on — e.g. a panel pinned to a laptop's built-in
// screen while every workspace they use lives on an external monitor. Ask
// Hyprland directly which monitor currently has focus, so the popup shows up
// where the user is actually looking instead of wherever the icon happens to be.
function getHyprlandFocusedDisplay() {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) return null;
  try {
    const out = require('child_process').execFileSync('hyprctl', ['monitors', '-j'], { timeout: 1000 });
    const monitors = JSON.parse(out.toString());
    const focused = monitors.find((m) => m.focused);
    if (!focused) return null;
    const point = { x: focused.x + 1, y: focused.y + 1 };
    return screen.getDisplayNearestPoint(point);
  } catch {
    return null;
  }
}

function positionPopupNearTray(win, trayBounds) {
  const { width, height } = win.getBounds();
  const margin = 16;

  // Real tray icon bounds (macOS/Windows) — anchor directly below/above it.
  if (trayBounds.width > 0 && trayBounds.height > 0) {
    const anchor = { x: trayBounds.x + trayBounds.width / 2, y: trayBounds.y + trayBounds.height };
    const display = screen.getDisplayNearestPoint(anchor);
    let x = Math.round(anchor.x - width / 2);
    let y = Math.round(anchor.y);
    if (anchor.y > display.workArea.y + display.workArea.height / 2) {
      y = Math.round(anchor.y - height - trayBounds.height);
    }
    x = Math.max(display.workArea.x, Math.min(x, display.workArea.x + display.workArea.width - width));
    y = Math.max(display.workArea.y, Math.min(y, display.workArea.y + display.workArea.height - height));
    win.setPosition(x, y, false);
    return;
  }

  // No real bounds (Linux/AppIndicator): show in the top-right corner of
  // whichever display currently has focus — a fixed, predictable spot,
  // rather than guessing from cursor position (unreliable across monitors
  // here) or the tray icon's own monitor (which may not be the one in use).
  const display = getHyprlandFocusedDisplay() || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const x = display.workArea.x + display.workArea.width - width - margin;
  const y = display.workArea.y + margin;
  win.setPosition(Math.round(x), Math.round(y), false);
}

function togglePopup() {
  if (!popup || popup.isDestroyed()) popup = createPopup();
  if (popup.isVisible()) {
    popup.hide();
    return;
  }
  const trayBounds = tray.getBounds();
  positionPopupNearTray(popup, trayBounds);
  popup.webContents.send('refresh');
  popup.show();
  popup.moveTop();
  popup.focus();
}

async function openTailshare() {
  const state = await getState();
  if (state.primaryUrl) shell.openExternal(state.primaryUrl);
}

function buildContextMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open tailshare', click: () => openTailshare() },
    { label: 'Show pairing QR', click: () => togglePopup() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();

  // "Template" images are a macOS-only convention (Electron auto-recolors
  // them for light/dark menu bars based on the filename). On Linux this
  // same filename convention still triggers template handling, which
  // produces a blank/transparent tray icon — so Linux/Windows get a
  // regular colored icon instead.
  const iconPath = process.platform === 'darwin'
    ? path.join(__dirname, 'assets', 'trayTemplate.png')
    : path.join(__dirname, 'assets', 'tray-icon-linux.png');
  const icon = nativeImage.createFromPath(iconPath);
  if (process.platform === 'darwin') icon.setTemplateImage(true);

  tray = new Tray(icon);
  tray.setToolTip('tailshare');

  // Linux tray icons go through AppIndicator (libayatana-appindicator),
  // whose spec has no separate "click" signal at all — unlike macOS/Windows,
  // it only supports showing a menu, on any click. A persistent context
  // menu is the only reliable way to interact with the icon there, so
  // "click"/"right-click" go unused and would silently never fire.
  if (process.platform === 'linux') {
    tray.setContextMenu(buildContextMenu());
  } else {
    tray.on('click', () => openTailshare());
    tray.on('right-click', () => tray.popUpContextMenu(buildContextMenu()));
  }

  startServer();

  // Opt-in: force the popup open shortly after launch, for verifying things
  // work end-to-end on a system where the tray icon itself isn't visible
  // (e.g. no tray host configured) or is hard to click precisely.
  if (process.env.TAILSHARE_TRAY_DEBUG_SHOW === '1') {
    setTimeout(() => togglePopup(), 1500);
  }

  ipcMain.handle('get-state', () => getState());
  ipcMain.handle('open-external', (_event, url) => shell.openExternal(url));
  ipcMain.handle('toggle-server', async () => {
    if (isRunning()) {
      stopServer();
    } else {
      startServer();
    }
    // Give a freshly-spawned server a moment to bind before the next status check.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return getState();
  });
  ipcMain.handle('quit', () => app.quit());
}).catch((err) => {
  console.error('[tailshare-tray] whenReady rejected:', err);
});

app.on('window-all-closed', () => {
  // Keep running in the tray even with no visible windows — this is the
  // whole point of a menu bar app.
});
