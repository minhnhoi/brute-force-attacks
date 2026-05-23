const { app, BrowserWindow, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const { spawn } = require("child_process");

const BACKEND_URL = "http://127.0.0.1:5000";
let mainWindow = null;
let backendProcess = null;
let backendLog = "";

function getProjectRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, "app");
  return path.join(__dirname, "..");
}

function getRuntimeRoot() {
  if (app.isPackaged) return app.getPath("userData");
  return getProjectRoot();
}

function getLogFile() {
  const logDir = path.join(getRuntimeRoot(), "logs");
  try {
    fs.mkdirSync(logDir, { recursive: true });
  } catch (_) {}
  return path.join(logDir, "electron-backend.log");
}

function appendLog(chunk) {
  const text = String(chunk || "");
  backendLog += text;
  if (backendLog.length > 12000) backendLog = backendLog.slice(-12000);
  try {
    fs.appendFileSync(getLogFile(), text);
  } catch (_) {}
  process.stdout.write(text);
}

function pingBackend(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.get(BACKEND_URL + "/api/health", (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        try {
          const data = JSON.parse(body || "{}");
          resolve(
            Boolean(data.ok && data.name === "YSt Adaptive Tools Backend"),
          );
        } catch (_) {
          resolve(false);
        }
      });
    });
    req.on("error", () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForBackend(timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt <= timeoutMs) {
    if (await pingBackend(1200)) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Backend không khởi động được trong thời gian chờ.");
}

function findBackendExe(root) {
  const exeName =
    process.platform === "win32" ? "yst-backend.exe" : "yst-backend";
  const candidates = [
    path.join(root, "backend_dist", exeName),
    path.join(root, "backend-dist", exeName),
    path.join(root, "backend", exeName),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function spawnBackend(command, args, cwd) {
  return new Promise((resolve, reject) => {
    appendLog(`\n[electron] Starting backend: ${command} ${args.join(" ")}\n`);

    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        YST_ELECTRON: "1",
        YST_APP_ROOT: cwd,
        YST_RUNTIME_DIR: getRuntimeRoot(),
      },
    });

    let failed = false;
    child.once("error", (err) => {
      failed = true;
      reject(err);
    });

    child.stdout?.on("data", appendLog);
    child.stderr?.on("data", appendLog);

    child.once("exit", (code, signal) => {
      if (!app.isQuitting) {
        appendLog(
          `\n[electron] Backend exited. code=${code} signal=${signal || ""}\n`,
        );
      }
    });

    setTimeout(() => {
      if (!failed) resolve(child);
    }, 300);
  });
}

async function startBackend() {
  const root = getProjectRoot();

  if (await pingBackend(500)) {
    appendLog(
      "\n[electron] Detected valid YSt backend at http://127.0.0.1:5000\n",
    );
    return;
  }

  const backendExe = findBackendExe(root);
  const backendScript = path.join(root, "backend", "app.py");

  const candidates = [];
  if (backendExe) {
    candidates.push({ command: backendExe, args: [] });
  }

  if (process.platform === "win32") {
    candidates.push(
      { command: process.env.PYTHON_PATH || "py", args: ["-3", backendScript] },
      { command: "python", args: [backendScript] },
      { command: "python3", args: [backendScript] },
    );
  } else {
    candidates.push(
      { command: process.env.PYTHON_PATH || "python3", args: [backendScript] },
      { command: "python", args: [backendScript] },
    );
  }

  let lastError = null;
  for (const candidate of candidates) {
    try {
      backendProcess = await spawnBackend(
        candidate.command,
        candidate.args,
        root,
      );
      await waitForBackend(30000);
      appendLog("\n[electron] Backend ready. Opening app window...\n");
      return;
    } catch (err) {
      lastError = err;
      appendLog(`\n[electron] Backend start failed: ${err.message}\n`);
      try {
        backendProcess?.kill();
      } catch (_) {}
      backendProcess = null;
    }
  }

  throw new Error(
    "Không thể chạy backend. Nếu chạy dev hãy cài Python dependencies: py -3 -m pip install -r backend\\requirements.txt\n\n" +
      "Nếu chạy bản đóng gói, hãy build lại bằng BUILD_ELECTRON_EXE.bat để tạo backend_dist\\yst-backend.exe.\n\n" +
      "Lỗi gần nhất: " +
      (lastError ? lastError.message : "unknown"),
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 650,
    backgroundColor: "#060b10",
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.loadURL(BACKEND_URL);
}

app.whenReady().then(async () => {
  try {
    await startBackend();
    createWindow();
  } catch (err) {
    dialog.showErrorBox(
      "YSt Adaptive Tools - lỗi khởi động backend",
      `${err.message}\n\nBackend log gần nhất:\n${backendLog || "(trống)"}\n\nLog file: ${getLogFile()}`,
    );
    app.quit();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on("before-quit", () => {
  app.isQuitting = true;
  if (backendProcess && !backendProcess.killed) {
    try {
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(backendProcess.pid), "/T", "/F"], {
          windowsHide: true,
        });
      } else {
        backendProcess.kill("SIGTERM");
      }
    } catch (_) {}
  }
});
