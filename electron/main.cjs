// The desktop shell: one window showing the built web app (dist/).
//
// Everything the app does lives in src/ and runs unchanged in a browser and,
// later, in a phone's WebView. This file only gives it a window, a microphone
// permission and an origin to load from.
//
// The page is served from app://hifz/ rather than file://: Tilawa fetches its
// model and reference with fetch(), and the microphone needs a secure origin.

const { app, BrowserWindow, protocol, net, session, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const DIST = path.join(__dirname, "..", "dist");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function serve() {
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname === "/" ? "/index.html" : pathname)));
    if (!file.startsWith(DIST)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 820,
    minWidth: 420,
    minHeight: 520,
    title: "Hifz",
    icon: path.join(__dirname, "..", "packaging", "icons", "hifz-256.png"),
    backgroundColor: "#e8e6e1",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  // HIFZ_DEV_URL=http://localhost:5173 runs the window against `npm run dev`, with live reload.
  win.loadURL(process.env.HIFZ_DEV_URL || "app://hifz/index.html");
  // Links out of the app open in the browser, not in this window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  serve();
  // The microphone is the one permission the app asks for.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "media"));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
