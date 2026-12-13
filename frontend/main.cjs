const { app, BrowserWindow, dialog, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const isDev = process.env.NODE_ENV === 'development';

// Required on Windows for `new Notification()` in the renderer to actually
// surface as a native toast — without a registered AppUserModelID, Windows
// silently drops notifications from unpackaged/dev Electron apps instead of
// erroring, which looks like "the popup code runs but nothing shows".
// No-op on macOS/Linux. Must run before app.whenReady().
if (process.platform === 'win32') {
  app.setAppUserModelId('com.projxon.orkavault');
}

// ── Memory & Performance Optimization ──────────────────────────────────────
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
app.commandLine.appendSwitch('disable-features', 'TranslateUI');

if (isDev) {
  app.commandLine.appendSwitch('no-proxy-server');
}

const DEV_URL = 'http://localhost:3000';
let mainWindow;

// ── Web-URL mode (Phase 11c) ───────────────────────────────────────────────
// OrkaAuth's sign-in ends with a redirect to OrkaVault's web URL, which a
// file:// page can't receive. A desktop build made with DESKTOP_WEB_URL
// (vite.config.js writes dist/desktop.json) loads that https URL instead of
// the bundled files, so sign-in runs exactly as in a browser: PKCE in the
// backend, httpOnly cookies, no custom protocol another program could claim.
// The window may only navigate to the app, the API and the OrkaAuth origins
// listed at build time; anything else opens in the system browser.
// Without desktop.json the bundled files load as before.

/** https origin, or http on localhost only (local rehearsal); else null. */
function trustedOrigin(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return u.origin;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin;
  } catch {
    // unparseable
  }
  return null;
}

/**
 * {webUrl, appOrigin, navOrigins:Set, csp} | null (bundled files).
 * Throws on a config that exists but is unusable: never fall back silently.
 */
function readWebMode() {
  let raw = null;
  if (isDev) {
    // `npm run electron:dev` with DESKTOP_WEB_URL set rehearses this mode.
    if (process.env.DESKTOP_WEB_URL) {
      raw = { webUrl: process.env.DESKTOP_WEB_URL, navOrigins: (process.env.DESKTOP_NAV_ORIGINS || '').split(',') };
    }
  } else {
    const file = path.join(__dirname, 'dist/desktop.json');
    if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  if (!raw) return null;

  const appOrigin = trustedOrigin(raw.webUrl);
  if (!appOrigin) throw new Error('desktop.json webUrl must be an https URL.');
  const navOrigins = new Set();
  for (const entry of Array.isArray(raw.navOrigins) ? raw.navOrigins : []) {
    if (!String(entry).trim()) continue;
    const origin = trustedOrigin(String(entry).trim());
    if (!origin) throw new Error(`desktop.json navOrigins entry is not an https origin: ${entry}`);
    navOrigins.add(origin);
  }
  return { webUrl: raw.webUrl, appOrigin, navOrigins, csp: typeof raw.csp === 'string' ? raw.csp : null };
}

let webMode = null;

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// ── Navigation / window-open policy (NEW-FEAT §11.4) ───────────────────────
// Bundled files: the CSP is a <meta> tag injected by `vite build`
// (csp.config.js): file:// pages have no response headers to attach one to.
// Web-URL mode: the same policy is attached as an enforced header to every
// page from the app origin (applyWebModeSession), whatever the host sends.

/** Is this URL part of the app itself (web URL, built files or the Vite dev server)? */
function isAppUrl(url) {
  if (webMode) return originOf(url) === webMode.appOrigin;
  try {
    const u = new URL(url);
    return isDev ? u.origin === new URL(DEV_URL).origin : u.protocol === 'file:';
  } catch {
    return false;
  }
}

/** May the main window itself go here? The app, or a listed sign-in origin. */
function isNavAllowed(url) {
  if (isAppUrl(url)) return true;
  return Boolean(webMode && trustedOrigin(url) && webMode.navOrigins.has(originOf(url)));
}

// Google Identity Services opens its sign-in popup on accounts.google.com.
function isGoogleSignInUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'accounts.google.com';
  } catch {
    return false;
  }
}

// Anything else leaves the app: open https/mailto links in the system
// browser/mail client, drop every other scheme (file:, javascript:, custom
// protocol handlers, ...).
function openExternallyIfSafe(url) {
  try {
    const { protocol } = new URL(url);
    if (protocol === 'https:' || protocol === 'mailto:') shell.openExternal(url);
  } catch {
    // unparseable: ignore
  }
}

function hardenWindow(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isGoogleSignInUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
        },
      };
    }
    openExternallyIfSafe(url);
    return { action: 'deny' };
  });

  // The Google popup itself may not open further windows.
  win.webContents.on('did-create-window', (child) => {
    child.webContents.setWindowOpenHandler(({ url }) => {
      openExternallyIfSafe(url);
      return { action: 'deny' };
    });
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isNavAllowed(url)) return;
    event.preventDefault();
    openExternallyIfSafe(url);
  });

  // Server redirects (the sign-in chain: API → OrkaAuth → API → app) don't
  // fire will-navigate. One that leaves the listed origins is stopped.
  win.webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
    const target = event.url ?? url;
    const mainFrame = event.isMainFrame ?? isMainFrame;
    if (!mainFrame || isNavAllowed(target)) return;
    event.preventDefault();
    console.error('[Electron] Blocked a redirect to an origin not listed for this build.');
  });

  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
}

// Permissions: only what OrkaVault uses (desktop notifications, copying a
// secret), and only for the app's own pages. The OrkaAuth pages and any
// other origin get nothing (Electron grants everything by default).
const APP_PERMISSIONS = new Set(['notifications', 'clipboard-sanitized-write']);

function hardenSession(ses) {
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(APP_PERMISSIONS.has(permission) && isAppUrl(details.requestingUrl || ''));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    APP_PERMISSIONS.has(permission) && isAppUrl(requestingOrigin || ''),
  );

  // Web-URL mode: enforce the desktop CSP on the app's pages (the web host
  // may only send it report-only). Dev keeps none: Vite HMR needs inline.
  if (webMode && webMode.csp && !isDev) {
    ses.webRequest.onHeadersReceived({ urls: [`${webMode.appOrigin}/*`] }, (details, callback) => {
      if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') {
        callback({});
        return;
      }
      const headers = { ...details.responseHeaders };
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'content-security-policy') delete headers[name];
      }
      headers['Content-Security-Policy'] = [webMode.csp];
      callback({ responseHeaders: headers });
    });
  }
}

/**
 * Load the renderer — either the Vite dev server (development)
 * or the built dist/index.html (production).
 */
async function loadRenderer() {
  if (!mainWindow) return;

  if (webMode) {
    await mainWindow.loadURL(webMode.webUrl);
    return;
  }

  if (!isDev) {
    // Production: load the built bundle
    const distPath = path.join(__dirname, 'dist/index.html');
    const fs = require('fs');
    if (fs.existsSync(distPath)) {
      await mainWindow.loadFile(distPath);
    } else {
      console.error('[Electron] dist/index.html not found. Run `npm run build` first.');
    }
    return;
  }

  // Development: load Vite dev server
  try {
    await mainWindow.loadURL(DEV_URL);
  } catch (error) {
    console.error(`[Electron] Failed to load ${DEV_URL}:`, error.message);
    // Retry after a short delay (Vite may still be starting)
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await mainWindow.loadURL(DEV_URL);
  }
}

/**
 * Create the main application window.
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    icon: path.join(__dirname, process.platform === 'win32' ? 'src/assets/OrkaVault.ico' : 'src/assets/OrkaVault.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // Off only for the plain Vite dev server; never for a loaded web URL.
      webSecurity: !isDev || Boolean(webMode),
      backgroundThrottling: true,
      preload: path.resolve(__dirname, 'preload.cjs'),
    },
    titleBarStyle: 'hiddenInset',
    show: false,
    backgroundColor: '#0b0f19', // Match OrkaVault's dark navy background
    title: 'OrkaVault Desktop',
  });

  // Remove default menu (File, View, Window, Help)
  mainWindow.setMenu(null);
  hardenWindow(mainWindow);

  // Load the app
  loadRenderer().catch((error) => {
    console.error('[Electron] Renderer failed to load:', error);
    mainWindow.show();
    mainWindow.focus();
  });

  // Show window when ready to avoid white flash
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── App Lifecycle ──────────────────────────────────────────────────────────

/** Read the build's mode and lock the session down, then open the window. */
function start() {
  try {
    webMode = readWebMode();
  } catch (error) {
    // A broken web-mode config must not fall back to another mode.
    dialog.showErrorBox('OrkaVault Desktop', `This build is misconfigured and can't start.\n\n${error.message}`);
    app.quit();
    return;
  }
  hardenSession(session.defaultSession);
  createWindow();
}

if (isDev) {
  // Development: just create the window
  app.whenReady().then(start);
} else {
  // Production: enforce single instance
  const gotTheLock = app.requestSingleInstanceLock();
  if (!gotTheLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });

    app.whenReady().then(start);
  }
}

// macOS: re-create window when dock icon is clicked
app.on('activate', () => { if (!mainWindow) createWindow(); });

// Quit when all windows are closed (except macOS)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
