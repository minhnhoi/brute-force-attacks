/* ════════════════════════════════════════════════════════════════
   BRUTE-FORCE ATTACK — Frontend Logic
   ════════════════════════════════════════════════════════════════ */

const BACKEND_ORIGIN =
  location.protocol === "http:" && location.port === "5000"
    ? location.origin
    : "http://127.0.0.1:5000";
const API = BACKEND_ORIGIN + "/api";
const WS = BACKEND_ORIGIN;

const state = {
  jobId: null,
  mode: "bruteforce",
  wordlistName: null,
  wordlistOriginalName: null,
  archiveInfo: null,
  running: false,
  totalCombos: 0,
  tried: 0,
  lastCurrent: "",
  lastProgress: {},

  resumeValue: "",
  resumeBaseTried: 0,
  resumeBaseElapsed: 0,
  resumeFullTotalCombos: 0,
  activeBaseTried: 0,
  activeBaseElapsed: 0,
  activeRunRemainingTotal: 0,
};

let socket = null;

function initSocketIO() {
  if (typeof window.io !== "function") {
    setConnStatus(false);
    termLog(
      "Socket.IO client chưa load. Chạy RUN_WEB_TEST.bat hoặc npm install để tạo frontend/vendor/socket.io.min.js",
      "error",
    );
    return;
  }

  socket = window.io(WS, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    timeout: 10000,
  });

  socket.on("connect", () => {
    setConnStatus(true);
    termLog("WebSocket connected › " + socket.id, "info");
    if (state.jobId) joinSocketRoom(state.jobId);
  });

  socket.on("disconnect", () => {
    setConnStatus(false);
    termLog("WebSocket disconnected", "warn");
  });

  socket.on("connect_error", (err) => {
    setConnStatus(false);
    termLog("WebSocket connect error: " + (err?.message || err), "warn");
  });

  socket.on("started", (data) => {
    termLog("Engine started › " + (data.mode || "attack"), "info");
  });
  socket.on("engine_log", (data) => {
    termLog(data.message || data.raw || JSON.stringify(data), "sys");
  });
  socket.on("engine_error", onError);
  socket.on("progress", onProgress);
  socket.on("found", onFound);
  socket.on("not_found", onNotFound);
  socket.on("stopped", onStopped);
  socket.on("error", onError);
}

function joinSocketRoom(jobId) {
  if (!jobId) return;
  if (!socket) {
    termLog("Socket.IO chưa sẵn sàng, sẽ tự join lại sau khi kết nối.", "warn");
    return;
  }
  socket.emit("join", { job_id: jobId });
}

const $ = (id) => document.getElementById(id);
const fmtNum = (n) => Number(n || 0).toLocaleString();
const fmtSize = (b) =>
  b < 1024 * 1024
    ? (b / 1024).toFixed(1) + " KB"
    : (b / 1024 / 1024).toFixed(2) + " MB";

function getBestWorkers() {
  const input =
    document.getElementById("workers") ||
    document.getElementById("worker-count") ||
    document.getElementById("threads");

  const fromInput = Number(input?.value);
  if (Number.isFinite(fromInput) && fromInput > 0) {
    return Math.max(1, Math.min(64, Math.floor(fromInput)));
  }

  const cpu = Number(navigator.hardwareConcurrency || 8);

  return Math.max(4, Math.min(12, cpu));
}

function setConnStatus(ok) {
  $("conn-dot").className = "dot " + (ok ? "connected" : "disconnected");
  $("conn-label").textContent = ok ? "CONNECTED" : "DISCONNECTED";
}

function termLog(msg, cls = "sys", options = {}) {
  const body = $("term-body");
  const div = document.createElement("div");
  div.className = "term-line " + cls;
  div.textContent = msg;
  div.style.transition = "opacity 0.25s ease, transform 0.25s ease";

  body.appendChild(div);
  body.scrollTop = body.scrollHeight;

  if (options.temporary) {
    const ttl = Number(options.ttl || 2000);
    setTimeout(() => {
      div.style.opacity = "0";
      div.style.transform = "translateX(8px)";
      setTimeout(() => div.remove(), 250);
    }, ttl);
  }

  const lines = body.children;
  if (lines.length > 300) lines[0].remove();
}

initSocketIO();

function updateStats({ tried = 0, speed = 0, elapsed = 0, length = "—" } = {}) {
  state.tried = tried;
  $("stat-tried").textContent = fmtNum(tried);
  $("stat-speed").textContent = fmtNum(speed);
  $("stat-elapsed").textContent = elapsed + "s";
  $("stat-len").textContent = length;
  if (state.totalCombos > 0) {
    const pct = Math.min(100, (tried / state.totalCombos) * 100);
    $("progress-bar").style.width = pct.toFixed(2) + "%";
    $("progress-label").textContent = pct.toFixed(1) + "%";
  } else {
    animateProgress();
  }
}

let _progDir = 1,
  _progVal = 0;
function animateProgress() {
  _progVal += _progDir * 0.5;
  if (_progVal >= 90 || _progVal <= 0) _progDir *= -1;
  $("progress-bar").style.width = _progVal + "%";
  $("progress-label").textContent = "SCANNING…";
}

function setRunning(yes) {
  state.running = yes;
  $("btn-crack").classList.toggle("hidden", yes);
  $("btn-stop").classList.toggle("hidden", !yes);
  if (yes) {
    $("result-banner").classList.add("hidden");

    if (state.activeBaseTried > 0) {
      $("stat-tried").textContent = fmtNum(state.activeBaseTried);
      $("stat-elapsed").textContent =
        state.activeBaseElapsed.toFixed(2).replace(/\.00$/, "") + "s";
      const pct = calcPercent(state.activeBaseTried, state.totalCombos);
      $("progress-bar").style.width = pct.toFixed(2) + "%";
      $("progress-label").textContent =
        pct > 0 ? pct.toFixed(1) + "%" : "RESUMING…";
    } else {
      $("progress-bar").style.width = "0%";
      $("progress-label").textContent = "RUNNING…";
    }
  }
}

function clearBrowserStorage() {
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch (_) {}
}

function resetClientState({ keepLog = false } = {}) {
  state.jobId = null;
  state.mode = "bruteforce";
  state.wordlistName = null;
  state.wordlistOriginalName = null;
  state.archiveInfo = null;
  state.running = false;
  state.totalCombos = 0;
  state.tried = 0;
  state.lastCurrent = "";
  state.lastProgress = {};
  state.resumeValue = "";
  state.resumeBaseTried = 0;
  state.resumeBaseElapsed = 0;
  state.resumeFullTotalCombos = 0;
  state.activeBaseTried = 0;
  state.activeBaseElapsed = 0;
  state.activeRunRemainingTotal = 0;
  _progVal = 0;
  _progDir = 1;

  clearBrowserStorage();

  $("file-input").value = "";
  $("wl-input").value = "";
  $("file-info").classList.add("hidden");
  $("wl-info").classList.add("hidden");
  $("fi-name").textContent = "";
  $("fi-size").textContent = "";
  $("fi-type").textContent = "";
  $("fi-job").textContent = "";
  $("wl-name").textContent = "";
  $("wl-size").textContent = "";

  $("cb-lower").checked = true;
  $("cb-upper").checked = false;
  $("cb-digits").checked = true;
  $("cb-special").checked = false;
  $("custom-chars").value = "";
  $("start-value").value = "";
  $("min-len").value = 1;
  $("max-len").value = 4;
  updateComboPreview();

  document
    .querySelectorAll(".mode-tab")
    .forEach((b) => b.classList.remove("active"));
  document
    .querySelector('.mode-tab[data-mode="bruteforce"]')
    ?.classList.add("active");
  $("mode-bruteforce").classList.remove("hidden");
  $("mode-wordlist").classList.add("hidden");

  $("current-pw").textContent = "—";
  $("stat-tried").textContent = "0";
  $("stat-speed").textContent = "0";
  $("stat-elapsed").textContent = "0s";
  $("stat-len").textContent = "—";
  $("progress-bar").style.width = "0%";
  $("progress-label").textContent = "IDLE";
  $("result-banner").classList.add("hidden");
  $("result-banner").classList.remove("failed");
  $("rb-title").textContent = "PASSWORD FOUND!";
  $("rb-password").textContent = "";
  $("rb-meta").textContent = "";
  $("btn-copy").classList.remove("hidden");

  $("btn-crack").disabled = true;
  $("btn-backup") && ($("btn-backup").disabled = true);
  $("btn-crack").classList.remove("hidden");
  $("btn-stop").classList.add("hidden");

  if (!keepLog) {
    $("term-body").innerHTML =
      '<div class="term-line sys">System reset clean.</div>';
  }
}

async function hardReset() {
  const ok = confirm(
    "Reset clean sẽ dừng job đang chạy, xóa file upload/temp/results và xóa local/session trên trình duyệt. Tiếp tục?",
  );
  if (!ok) return;

  termLog("Reset clean requested…", "warn");
  try {
    const res = await fetch(API + "/reset", { method: "POST" });
    const data = await res.json();

    if (!(data.success || data.ok)) {
      termLog(
        "Reset error: " + (data.error || data.message || "unknown"),
        "error",
      );
      return;
    }

    resetClientState();
    termLog("Backend reset clean ✔", "success");
    termLog("Active jobs: 0 | Uploads: 0 | Wordlists: 0", "sys");
  } catch (err) {
    termLog("Reset request failed: " + err.message, "error");
  }
}

function cleanResumeValue(value) {
  const v = String(value || "").trim();
  if (
    !v ||
    v === "—" ||
    v === "-" ||
    v.includes("FOUND") ||
    v.includes("SCANNING")
  )
    return "";
  return v;
}

function asNum(value, fallback = 0) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }

  if (value === null || value === undefined) return fallback;

  const raw = String(value).trim();
  if (!raw) return fallback;

  const cleaned = raw.replace(/,/g, "").replace(/[^0-9.+\-eE]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function clampPercent(value) {
  const n = asNum(value, 0);
  return Math.max(0, Math.min(100, n));
}

function readProgressNumber(
  progress = {},
  keys = [],
  displayKey = "",
  fallback = 0,
) {
  const display = progress.display || {};
  const candidates = [
    ...keys.map((key) => progress?.[key]),
    displayKey ? display?.[displayKey] : undefined,
  ];

  for (const value of candidates) {
    const n = asNum(value, NaN);
    if (Number.isFinite(n) && n > 0) return n;
  }

  for (const value of candidates) {
    const n = asNum(value, NaN);
    if (Number.isFinite(n)) return n;
  }

  return fallback;
}

function getProgressTried(progress = {}) {
  return readProgressNumber(
    progress,
    ["tried", "checked", "attempts", "base_tried", "done"],
    "tried_text",
    0,
  );
}

function getProgressElapsed(progress = {}) {
  return readProgressNumber(
    progress,
    ["elapsed", "elapsed_sec", "seconds", "time"],
    "elapsed_text",
    0,
  );
}

function getProgressSpeed(progress = {}) {
  return readProgressNumber(
    progress,
    ["speed", "p_s", "rate"],
    "speed_text",
    0,
  );
}

function getProgressPercent(progress = {}) {
  const display = progress.display || {};
  const candidates = [
    progress.percent,
    progress.progress_percent,
    progress.label,
    progress.bar_width,
    display.progress_label,
  ];

  for (const value of candidates) {
    const n = asNum(value, NaN);
    if (Number.isFinite(n) && n > 0) return clampPercent(n);
  }

  return 0;
}

function calcPercent(tried, total) {
  const t = asNum(total, 0);
  if (t <= 0) return 0;
  return clampPercent((asNum(tried, 0) / t) * 100);
}

function resolveTotalCombosFromProgress(progress = {}) {
  const direct = readProgressNumber(
    progress,
    ["total_combos", "total", "total_combinations", "display_total"],
    "",
    0,
  );
  if (direct > 0) return direct;

  const tried = getProgressTried(progress);
  const percent = getProgressPercent(progress);
  if (tried > 0 && percent > 0) {
    return Math.round((tried * 100) / percent);
  }

  return 0;
}

function rememberImportedProgress(progress = {}, resumeValue = "") {
  const tried = getProgressTried(progress);
  const elapsed = getProgressElapsed(progress);
  const total = resolveTotalCombosFromProgress(progress);

  state.resumeValue = cleanResumeValue(
    resumeValue || progress.resume_value || progress.current_value,
  );
  state.resumeBaseTried = tried;
  state.resumeBaseElapsed = elapsed;
  state.resumeFullTotalCombos = total;
  if (total > 0) state.totalCombos = total;
}

function prepareRunBaseline(startValue = "") {
  const start = cleanResumeValue(startValue);
  const saved = cleanResumeValue(state.resumeValue);

  const uiBaseTried = parseUiNumber($("stat-tried")?.textContent || 0);
  const uiBaseElapsed = parseUiNumber($("stat-elapsed")?.textContent || 0);
  const baseTried = Math.max(state.resumeBaseTried || 0, uiBaseTried || 0);
  const baseElapsed = Math.max(
    state.resumeBaseElapsed || 0,
    uiBaseElapsed || 0,
  );

  const canResumeCounters =
    state.mode === "bruteforce" &&
    !!start &&
    !!saved &&
    start === saved &&
    baseTried > 0;

  if (canResumeCounters) {
    state.activeBaseTried = baseTried;
    state.activeBaseElapsed = baseElapsed;
    if (state.resumeFullTotalCombos > 0)
      state.totalCombos = state.resumeFullTotalCombos;
  } else {
    state.activeBaseTried = 0;
    state.activeBaseElapsed = 0;
    state.activeRunRemainingTotal = 0;
  }
}

function mergeRunProgress(data = {}) {
  const sessionTried = Math.max(0, asNum(data.tried, 0));
  const sessionElapsed = Math.max(0, asNum(data.elapsed, 0));

  let tried = state.activeBaseTried + sessionTried;
  const elapsed = state.activeBaseElapsed + sessionElapsed;

  if (state.running && state.tried > 0 && tried < state.tried) {
    tried = state.tried;
  }

  const percent = calcPercent(tried, state.totalCombos);

  return {
    ...data,
    session_tried: sessionTried,
    session_elapsed: sessionElapsed,
    tried,
    elapsed,
    total_combos:
      state.totalCombos || data.total || data.total_combinations || 0,
    percent,
    bar_width: percent.toFixed(2) + "%",
    label: percent > 0 ? percent.toFixed(1) + "%" : data.label || "RUNNING…",
    display: {
      tried_text: fmtNum(tried),
      speed_text: fmtNum(data.speed || 0),
      elapsed_text: elapsed.toFixed(2).replace(/\.00$/, "") + "s",
      length_text: data.length || "—",
      progress_label:
        percent > 0 ? percent.toFixed(1) + "%" : data.label || "RUNNING…",
    },
  };
}

function parseUiNumber(value) {
  const raw = String(value || "0")
    .replace(/,/g, "")
    .replace(/[^0-9.\-]/g, "");
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function getProgressPercentFromUi() {
  const label = String($("progress-label")?.textContent || "").trim();
  const fromLabel = label.match(/([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (fromLabel) return Number(fromLabel[1]);

  const width = String($("progress-bar")?.style?.width || "").trim();
  const fromWidth = width.match(/([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (fromWidth) return Number(fromWidth[1]);

  return 0;
}

function getProgressUiSnapshot() {
  const tried = parseUiNumber($("stat-tried")?.textContent || state.tried || 0);
  const speed = parseUiNumber(
    $("stat-speed")?.textContent || state.lastProgress.speed || 0,
  );
  const elapsedText = String($("stat-elapsed")?.textContent || "0s").trim();
  const elapsed = parseUiNumber(elapsedText);
  const lengthText = String($("stat-len")?.textContent || "—").trim() || "—";
  const label =
    String($("progress-label")?.textContent || "IDLE").trim() || "IDLE";
  const percent = Math.max(0, Math.min(100, getProgressPercentFromUi()));
  const barWidth =
    String($("progress-bar")?.style?.width || "").trim() || percent + "%";

  return {
    tried,
    speed,
    elapsed,
    length: lengthText,
    percent,
    bar_width: barWidth,
    label,
    display: {
      tried_text: $("stat-tried")?.textContent || fmtNum(tried),
      speed_text: $("stat-speed")?.textContent || fmtNum(speed),
      elapsed_text: elapsedText || elapsed + "s",
      length_text: lengthText,
      progress_label: label,
    },
  };
}

function restoreProgressUi(progress = {}) {
  const display = progress.display || {};
  const tried = getProgressTried(progress);
  const speed = getProgressSpeed(progress);
  const elapsed = getProgressElapsed(progress);
  const length = progress.length || display.length_text || "—";
  const total = resolveTotalCombosFromProgress(progress);

  state.tried = tried;
  state.lastProgress = {
    ...progress,
    tried,
    elapsed,
    total_combos: total || progress.total_combos || 0,
  };
  if (total > 0) state.totalCombos = total;

  $("stat-tried").textContent = display.tried_text || fmtNum(tried);
  $("stat-speed").textContent = display.speed_text || fmtNum(speed);
  $("stat-elapsed").textContent = display.elapsed_text || elapsed + "s";
  $("stat-len").textContent = length;

  const savedPercent = clampPercent(
    getProgressPercent(progress) || calcPercent(tried, total),
  );
  const hasSavedPercent = Number.isFinite(savedPercent) && savedPercent > 0;
  const savedBarWidth =
    progress.bar_width ||
    (hasSavedPercent ? savedPercent.toFixed(2) + "%" : "0%");
  const savedLabel =
    display.progress_label ||
    progress.label ||
    (hasSavedPercent ? savedPercent.toFixed(1) + "%" : "IDLE");

  $("progress-bar").style.width = savedBarWidth;
  $("progress-label").textContent = savedLabel;
}

function getBackupSnapshot() {
  const currentValue = cleanResumeValue(
    state.lastCurrent || $("current-pw").textContent,
  );
  const typedStart = cleanResumeValue($("start-value").value);
  const resumeValue = currentValue || typedStart;

  return {
    job_id: state.jobId,
    mode: state.mode,
    wordlist_filename: state.wordlistName,
    wordlist_original_name:
      state.wordlistOriginalName ||
      $("wl-name").textContent ||
      state.wordlistName,
    archive_original_name:
      state.archiveInfo?.filename || $("fi-name").textContent,
    resume_value: resumeValue,
    ui: {
      lower: $("cb-lower").checked,
      upper: $("cb-upper").checked,
      digits: $("cb-digits").checked,
      special: $("cb-special").checked,
      custom: $("custom-chars").value,
      min_len: parseInt($("min-len").value) || 1,
      max_len: parseInt($("max-len").value) || 1,
      start_value: typedStart,
      workers: getBestWorkers(),
    },
    progress: {
      ...getProgressUiSnapshot(),
      current_value: currentValue,
      resume_value: resumeValue,
      total_combos: state.totalCombos || 0,
    },
  };
}

function getFilenameFromDisposition(disposition) {
  const text = String(disposition || "");
  const match = text.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  return match
    ? decodeURIComponent(match[1].replace(/"/g, ""))
    : "yst_backup.ystbackup.zip";
}

async function exportBackup() {
  if (!state.jobId) {
    termLog("Chưa có target file để backup.", "warn");
    return;
  }

  const snapshot = getBackupSnapshot();
  termLog("Creating backup snapshot…", "info");

  try {
    const res = await fetch(API + "/backup/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      termLog(
        "Backup error: " + (err.error || err.message || res.statusText),
        "error",
      );
      return;
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = getFilenameFromDisposition(
      res.headers.get("Content-Disposition"),
    );
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    termLog(
      "Backup exported ✔ Resume value: " +
        (snapshot.resume_value || "from beginning"),
      "success",
    );
  } catch (err) {
    termLog("Backup request failed: " + err.message, "error");
  }
}

function applyImportedBackup(data) {
  const manifest = data.manifest || {};
  const ui = manifest.ui || {};
  const progress = manifest.progress || {};

  resetClientState({ keepLog: true });

  state.jobId = data.job_id || data.file_id;
  state.archiveInfo = {
    filename: data.filename,
    size: data.size,
    type: String(data.type || "").toUpperCase(),
  };
  state.wordlistName = data.wordlist_filename || null;
  state.wordlistOriginalName = data.wordlist_filename || null;
  state.totalCombos = resolveTotalCombosFromProgress(progress);
  state.tried = getProgressTried(progress);
  state.lastCurrent = cleanResumeValue(
    progress.current_value || manifest.resume_value,
  );
  state.lastProgress = progress;

  joinSocketRoom(state.jobId);

  $("fi-name").textContent =
    data.filename || manifest.archive?.original_name || "imported archive";
  $("fi-size").textContent = fmtSize(data.size || manifest.archive?.size || 0);
  $("fi-type").textContent = String(
    data.type || manifest.archive?.type || "",
  ).toUpperCase();
  $("fi-job").textContent = state.jobId;
  $("file-info").classList.remove("hidden");

  if (state.wordlistName) {
    $("wl-name").textContent = state.wordlistName;
    $("wl-size").textContent = fmtSize(manifest.wordlist?.size || 0);
    $("wl-info").classList.remove("hidden");
  }

  $("cb-lower").checked = ui.lower !== false;
  $("cb-upper").checked = !!ui.upper;
  $("cb-digits").checked = ui.digits !== false;
  $("cb-special").checked = !!ui.special;
  $("custom-chars").value = ui.custom || "";
  $("min-len").value = ui.min_len || 1;
  $("max-len").value = ui.max_len || 4;

  const resumeValue = cleanResumeValue(
    manifest.resume_value ||
      progress.resume_value ||
      progress.current_value ||
      ui.start_value,
  );
  $("start-value").value = resumeValue;

  setMode(manifest.mode || "bruteforce");
  updateComboPreview();

  $("current-pw").textContent = resumeValue || progress.current_value || "—";
  restoreProgressUi(progress);
  rememberImportedProgress(progress, resumeValue);

  checkEnableCrack();
  termLog("Backup imported ✔", "success");
  termLog("Resume from: " + (resumeValue || "beginning"), "info");
}

async function importBackupFile(file) {
  if (!file) return;
  termLog("Importing backup › " + file.name, "info");

  const fd = new FormData();
  fd.append("file", file);

  try {
    const res = await fetch(API + "/backup/import", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();

    if (!(data.success || data.ok)) {
      termLog(
        "Import error: " + (data.error || data.message || "unknown"),
        "error",
      );
      return;
    }

    applyImportedBackup(data);
  } catch (err) {
    termLog("Import request failed: " + err.message, "error");
  } finally {
    const input = $("backup-input");
    if (input) input.value = "";
  }
}

(function initMatrix() {
  const canvas = $("matrix-canvas");
  const ctx = canvas.getContext("2d");
  const chars =
    "アァカサタナハマヤャラワガザダバパイィキシチニヒミリヰギジヂビピウゥクスツヌフムユュルグズヅブプエェケセテネヘメレヱゲゼデベペオォコソトノホモヨョロヲゴゾドボポヴッン0123456789ABCDEF";
  let cols, drops;

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    cols = Math.floor(canvas.width / 16);
    drops = Array(cols).fill(1);
  }

  function draw() {
    ctx.fillStyle = "rgba(0,13,0,0.05)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#00ff41";
    ctx.font = "14px 'Share Tech Mono'";
    drops.forEach((y, i) => {
      const ch = chars[Math.floor(Math.random() * chars.length)];
      ctx.fillText(ch, i * 16, y * 16);
      if (y * 16 > canvas.height && Math.random() > 0.975) drops[i] = 0;
      drops[i]++;
    });
  }

  resize();
  window.addEventListener("resize", resize);
  setInterval(draw, 50);
})();

const dropZone = $("drop-zone");
const fileInput = $("file-input");

dropZone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => {
  if (e.target.files[0]) handleArchiveFile(e.target.files[0]);
});
dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});
dropZone.addEventListener("dragleave", () =>
  dropZone.classList.remove("drag-over"),
);
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  if (e.dataTransfer.files[0]) handleArchiveFile(e.dataTransfer.files[0]);
});

function getArchiveExt(fileName) {
  const name = (fileName || "").toLowerCase();
  if (name.endsWith(".tar.gz")) return "tar.gz";
  if (name.endsWith(".tar.bz2")) return "tar.bz2";
  if (name.endsWith(".tar.xz")) return "tar.xz";
  if (name.endsWith(".zip.001")) return "zip.001";
  return name.split(".").pop();
}

function isSupportedArchive(fileName) {
  const ext = getArchiveExt(fileName);
  return [
    "zip",
    "7z",
    "rar",
    "tar",
    "gz",
    "tgz",
    "bz2",
    "xz",
    "wim",
    "001",
    "tar.gz",
    "tar.bz2",
    "tar.xz",
    "zip.001",
  ].includes(ext);
}

async function handleArchiveFile(file) {
  const ext = getArchiveExt(file.name);
  if (!isSupportedArchive(file.name)) {
    termLog("Unsupported file type: " + ext, "error");
    return;
  }
  termLog("Uploading › " + file.name, "info");

  const fd = new FormData();
  fd.append("file", file);

  try {
    const res = await fetch(API + "/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!(data.success || data.ok)) {
      termLog(
        "Upload error: " + (data.error || data.message || "unknown"),
        "error",
      );
      return;
    }

    state.jobId = data.job_id || data.file_id;
    state.archiveInfo = {
      filename: data.filename || file.name,
      size: data.size || file.size,
      type: ext.toUpperCase(),
    };

    joinSocketRoom(state.jobId);

    $("fi-name").textContent = data.filename || file.name;
    $("fi-size").textContent = fmtSize(data.size || file.size);
    $("fi-type").textContent = ext.toUpperCase();
    $("fi-job").textContent = state.jobId;
    $("file-info").classList.remove("hidden");

    termLog("File uploaded successfully ✔", "success");
    termLog("Job ID: " + state.jobId, "sys");
    checkEnableCrack();
  } catch (err) {
    termLog("Network error: " + err.message, "error");
  }
}

const wlDropZone = $("wl-drop-zone");
const wlInput = $("wl-input");

wlDropZone.addEventListener("click", () => wlInput.click());
wlInput.addEventListener("change", (e) => {
  if (e.target.files[0]) handleWordlistFile(e.target.files[0]);
});
wlDropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  wlDropZone.classList.add("drag-over");
});
wlDropZone.addEventListener("dragleave", () =>
  wlDropZone.classList.remove("drag-over"),
);
wlDropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  wlDropZone.classList.remove("drag-over");
  if (e.dataTransfer.files[0]) handleWordlistFile(e.dataTransfer.files[0]);
});

async function handleWordlistFile(file) {
  termLog("Uploading wordlist › " + file.name, "info");
  const fd = new FormData();
  fd.append("file", file);
  try {
    const res = await fetch(API + "/upload/wordlist", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!(data.success || data.ok)) {
      termLog(
        "Wordlist upload error: " + (data.error || data.message || "unknown"),
        "error",
      );
      return;
    }
    state.wordlistName = data.filename;
    state.wordlistOriginalName = file.name;
    $("wl-name").textContent = file.name;
    $("wl-size").textContent = fmtSize(data.size);
    $("wl-info").classList.remove("hidden");
    termLog("Wordlist uploaded ✔  (" + fmtSize(data.size) + ")", "success");
    checkEnableCrack();
  } catch (err) {
    termLog("Network error: " + err.message, "error");
  }
}

function setMode(mode) {
  state.mode = mode === "wordlist" ? "wordlist" : "bruteforce";
  document
    .querySelectorAll(".mode-tab")
    .forEach((b) => b.classList.remove("active"));
  document
    .querySelector(`.mode-tab[data-mode="${state.mode}"]`)
    ?.classList.add("active");
  $("mode-bruteforce").classList.toggle("hidden", state.mode !== "bruteforce");
  $("mode-wordlist").classList.toggle("hidden", state.mode !== "wordlist");
  checkEnableCrack();
}

document.querySelectorAll(".mode-tab").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});

function candidateIndexFromValue(charset, value) {
  let idx = 0;
  const base = charset.length;
  for (const ch of value) {
    const pos = charset.indexOf(ch);
    if (pos < 0) return null;
    idx = idx * base + pos;
  }
  return idx;
}

function estimateRemainingCombos(charset, minLen, maxLen, startValue) {
  if (!charset.length) return 0;

  if (!startValue) {
    if (minLen > maxLen) return 0;
    let total = 0;
    for (let l = minLen; l <= maxLen; l++) total += Math.pow(charset.length, l);
    return total;
  }

  const startLen = startValue.length;
  if (startLen > maxLen) return 0;

  const startIndex = candidateIndexFromValue(charset, startValue);
  if (startIndex === null) return 0;

  let total = 0;
  for (let l = startLen; l <= maxLen; l++) {
    let part = Math.pow(charset.length, l);
    if (l === startLen) part = Math.max(0, part - startIndex);
    total += part;
  }
  return total;
}

function syncStartValuePriority() {
  const startValue = ($("start-value").value || "").trim();
  const minInput = $("min-len");
  const hasStart = !!startValue;

  minInput.disabled = hasStart;
  minInput.title = hasStart
    ? "START FROM VALUE đang bật nên MIN LENGTH bị bỏ qua."
    : "";
  minInput.classList.toggle("input-disabled", hasStart);
}

function updateComboPreview() {
  syncStartValuePriority();

  const charset = buildCharset();
  const minLen = parseInt($("min-len").value) || 1;
  const maxLen = parseInt($("max-len").value) || 4;
  const startValue = ($("start-value").value || "").trim();
  const total = estimateRemainingCombos(charset, minLen, maxLen, startValue);
  $("combo-count").textContent = total > 0 ? fmtNum(total) : "—";
}

[
  "cb-lower",
  "cb-upper",
  "cb-digits",
  "cb-special",
  "custom-chars",
  "start-value",
  "min-len",
  "max-len",
].forEach((id) => $(id)?.addEventListener("input", updateComboPreview));
updateComboPreview();

function buildCharset() {
  let cs = "";
  if ($("cb-lower").checked) cs += "abcdefghijklmnopqrstuvwxyz";
  if ($("cb-upper").checked) cs += "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if ($("cb-digits").checked) cs += "0123456789";
  if ($("cb-special").checked) cs += "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
  const custom = $("custom-chars").value;
  for (const ch of custom) {
    if (!cs.includes(ch)) cs += ch;
  }
  return cs;
}

function checkEnableCrack() {
  const archiveReady = !!state.jobId;
  const wordlistReady = state.mode === "wordlist" ? !!state.wordlistName : true;
  $("btn-crack").disabled = !(archiveReady && wordlistReady);
  const backupBtn = $("btn-backup");
  if (backupBtn) backupBtn.disabled = !archiveReady;
}

$("btn-crack").addEventListener("click", async () => {
  if (!state.jobId) return;

  const startValueBeforeRun =
    state.mode === "bruteforce" ? ($("start-value").value || "").trim() : "";
  prepareRunBaseline(startValueBeforeRun);
  setRunning(true);
  $("result-banner").classList.add("hidden");
  termLog("══ ATTACK STARTED ══", "warn");

  try {
    let res, data;
    if (state.mode === "bruteforce") {
      const startValue = startValueBeforeRun;
      const maxLen = parseInt($("max-len").value) || 1;
      const payload = {
        job_id: state.jobId,
        lower: $("cb-lower").checked,
        upper: $("cb-upper").checked,
        digits: $("cb-digits").checked,
        special: $("cb-special").checked,
        custom: $("custom-chars").value,
        start_value: startValue,

        min_len: startValue ? startValue.length : parseInt($("min-len").value),
        max_len: maxLen,
        workers: getBestWorkers(),
      };
      termLog(
        "Mode: BRUTE-FORCE | charset: " +
          buildCharset().length +
          " chars | len " +
          (payload.start_value ? payload.start_value.length : payload.min_len) +
          "–" +
          payload.max_len +
          (payload.start_value
            ? " | start: " + payload.start_value + " | min ignored"
            : ""),
        "info",
      );
      res = await fetch(API + "/crack/bruteforce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      data = await res.json();
      if (data.success || data.ok) {
        const remainingTotal = asNum(data.total_combinations, 0);
        state.activeRunRemainingTotal = remainingTotal;

        if (state.activeBaseTried > 0) {
          if (
            !(state.totalCombos > 0) ||
            state.totalCombos < state.activeBaseTried + remainingTotal
          ) {
            state.totalCombos = state.activeBaseTried + remainingTotal;
          }
          termLog(
            "Resume base: " +
              fmtNum(state.activeBaseTried) +
              " | Remaining: " +
              fmtNum(remainingTotal) +
              " | Display total: " +
              fmtNum(state.totalCombos),
            "info",
          );
        } else {
          state.totalCombos = remainingTotal;
          termLog("Total combinations: " + fmtNum(remainingTotal), "info");
        }
      }
    } else {
      const payload = {
        job_id: state.jobId,
        wordlist_filename: state.wordlistName,
        workers: getBestWorkers(),
      };
      termLog("Mode: WORDLIST ATTACK", "info");
      res = await fetch(API + "/crack/wordlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      data = await res.json();
    }

    if (!(data.success || data.ok)) {
      termLog("Error: " + (data.error || data.message || "unknown"), "error");
      setRunning(false);
    }
  } catch (err) {
    termLog("Network error: " + err.message, "error");
    setRunning(false);
  }
});

$("btn-stop").addEventListener("click", async () => {
  if (!state.jobId) return;
  termLog("Sending stop signal…", "warn");
  try {
    await fetch(API + "/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: state.jobId }),
    });
  } catch (e) {
    termLog("Stop request failed: " + e.message, "error");
  }
});

$("btn-reset").addEventListener("click", hardReset);
$("btn-backup")?.addEventListener("click", exportBackup);
$("btn-import")?.addEventListener("click", () => $("backup-input")?.click());
$("backup-input")?.addEventListener("change", (e) => {
  if (e.target.files[0]) importBackupFile(e.target.files[0]);
});

$("btn-copy").addEventListener("click", () => {
  const pw = $("rb-password").textContent;
  if (!pw) return;
  navigator.clipboard.writeText(pw).then(() => {
    $("btn-copy").textContent = "✔ COPIED!";
    setTimeout(() => ($("btn-copy").textContent = "⎘ COPY PASSWORD"), 2000);
  });
});

function isCurrentJobEvent(data = {}) {
  return !data.job_id || !state.jobId || data.job_id === state.jobId;
}

function onProgress(data) {
  if (!isCurrentJobEvent(data)) return;
  const merged = mergeRunProgress(data);
  state.lastCurrent = cleanResumeValue(data.current);
  state.lastProgress = merged;
  $("current-pw").textContent = data.current || "—";
  updateStats({
    tried: merged.tried,
    speed: data.speed,
    elapsed: merged.elapsed,
    length: data.length || "—",
  });
  termLog(
    `[${merged.elapsed.toFixed(2).replace(/\.00$/, "")}s] Tried: ${fmtNum(merged.tried)} | +${fmtNum(merged.session_tried)} this run | Speed: ${fmtNum(data.speed)}/s | Current: ${data.current || "—"}`,
    "sys",
    { temporary: true, ttl: 2000 },
  );
}

function onFound(data) {
  if (!isCurrentJobEvent(data)) return;
  const merged = mergeRunProgress(data);
  state.lastProgress = merged;
  setRunning(false);
  $("current-pw").textContent = "✔ FOUND!";
  updateStats({ tried: merged.tried, elapsed: merged.elapsed, speed: 0 });
  $("progress-bar").style.width = "100%";
  $("progress-label").textContent = "100% — FOUND!";

  const banner = $("result-banner");
  banner.classList.remove("hidden", "failed");
  $("rb-title").textContent = "🔓 PASSWORD CRACKED!";
  $("rb-password").textContent = data.password;
  $("rb-meta").textContent =
    `Tried: ${fmtNum(merged.tried)} passwords in ${merged.elapsed.toFixed(2).replace(/\.00$/, "")}s`;
  $("btn-copy").classList.remove("hidden");

  termLog("══════════════════════════════════", "found");
  termLog("PASSWORD FOUND: " + data.password, "found");
  termLog(
    "Tried: " +
      fmtNum(merged.tried) +
      " | Time: " +
      merged.elapsed.toFixed(2).replace(/\.00$/, "") +
      "s",
    "found",
  );
  termLog("══════════════════════════════════", "found");
}

function onNotFound(data) {
  if (!isCurrentJobEvent(data)) return;
  const merged = mergeRunProgress(data);
  state.lastProgress = merged;
  setRunning(false);
  $("progress-bar").style.width = "100%";
  $("progress-label").textContent = "EXHAUSTED";

  const banner = $("result-banner");
  banner.classList.remove("hidden");
  banner.classList.add("failed");
  $("rb-title").textContent = "❌ PASSWORD NOT FOUND";
  $("rb-password").textContent = "";
  $("rb-meta").textContent =
    `Exhausted ${fmtNum(merged.tried)} combinations in ${merged.elapsed.toFixed(2).replace(/\.00$/, "")}s`;
  $("btn-copy").classList.add("hidden");

  termLog("Attack exhausted. Password not found in search space.", "error");
  termLog(
    "Tried: " +
      fmtNum(merged.tried) +
      " | Time: " +
      merged.elapsed.toFixed(2).replace(/\.00$/, "") +
      "s",
    "warn",
  );
}

function onStopped(data = {}) {
  if (!isCurrentJobEvent(data)) return;
  const merged =
    data.tried !== undefined || data.elapsed !== undefined
      ? mergeRunProgress(data)
      : { ...state.lastProgress };
  state.lastProgress = { ...state.lastProgress, ...merged };
  setRunning(false);
  $("progress-label").textContent = "STOPPED";
  termLog("Attack stopped by user.", "warn");
  termLog(
    "Tried: " +
      fmtNum(merged.tried || state.tried || 0) +
      " | Time: " +
      (merged.elapsed || 0) +
      "s",
    "warn",
  );
}

function onError(data = {}) {
  if (!isCurrentJobEvent(data)) return;
  setRunning(false);
  termLog(
    "ERROR: " +
      (data.message || data.error || data.raw || JSON.stringify(data)),
    "error",
  );
}

resetClientState({ keepLog: true });
termLog("BRUTE-FORCE ATTACK v1.0 initialized", "success");
termLog("Waiting for target file…", "sys");
