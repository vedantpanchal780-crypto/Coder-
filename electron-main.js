const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let llamaServerProcess = null;
let engineOperation = Promise.resolve();

function isExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    backgroundColor: '#0b0d12',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL() && isExternalUrl(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  void window.loadFile(path.join(__dirname, 'www', 'electron-dist', 'index.html'));
}

function stopLlamaServer() {
  const child = llamaServerProcess;
  llamaServerProcess = null;
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(finish, 5000);
    child.once('exit', finish);
    if (!child.kill()) finish();
  });
}

async function waitForLlamaServer(child) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('llama-server exited before becoming ready.');
    }
    try {
      const response = await fetch('http://127.0.0.1:8080/health', {
        signal: AbortSignal.timeout(1000)
      });
      if (response.status === 200) return;
    } catch {
      // The server may not have opened its port yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('llama-server did not become ready within 60 seconds.');
}

async function loadLlamaModel({ modelPath, n_ctx = 8192, n_threads = 4 } = {}) {
  if (typeof modelPath !== 'string' || !path.isAbsolute(modelPath) ||
      path.extname(modelPath).toLowerCase() !== '.gguf') {
    throw new Error('Select a valid .gguf model file.');
  }
  if (!fs.existsSync(modelPath)) throw new Error('The selected model file does not exist.');

  await stopLlamaServer();
  const executable = path.join(process.resourcesPath, 'llama-bin', 'llama-server.exe');
  if (!fs.existsSync(executable)) throw new Error('Bundled llama-server.exe was not found.');

  const child = spawn(executable, [
    '-m', modelPath,
    '-c', String(n_ctx),
    '-t', String(n_threads),
    '-ngl', '99',
    '--host', '127.0.0.1',
    '--port', '8080'
  ], { windowsHide: true });
  llamaServerProcess = child;
  const spawnResult = new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.stderr.on('data', (data) => console.error('[llama-server]', data.toString().trim()));
  child.stdout.on('data', (data) => console.log('[llama-server]', data.toString().trim()));
  child.once('error', (error) => console.error('Could not start llama-server:', error));

  try {
    await spawnResult;
    await waitForLlamaServer(child);
    return { ok: true, baseUrl: 'http://127.0.0.1:8080/v1' };
  } catch (error) {
    await stopLlamaServer();
    throw error;
  }
}

function queueEngineOperation(operation) {
  const result = engineOperation.then(operation);
  engineOperation = result.catch(() => {});
  return result;
}

ipcMain.handle('desktop-llama:browse-gguf', async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(window, {
    defaultPath: app.getPath('downloads'),
    properties: ['openFile'],
    filters: [{ name: 'GGUF models', extensions: ['gguf'] }]
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('desktop-llama:load-model', (_event, options) =>
  queueEngineOperation(() => loadLlamaModel(options)));
ipcMain.handle('desktop-llama:unload-model', () =>
  queueEngineOperation(() => stopLlamaServer()));
ipcMain.handle('desktop-llama:get-status', () => ({
  running: Boolean(llamaServerProcess && llamaServerProcess.exitCode === null &&
    llamaServerProcess.signalCode === null)
}));

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  void stopLlamaServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
