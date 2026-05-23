from pathlib import Path
import io
import json
import shutil
import uuid
import zipfile
from datetime import datetime

from flask import Flask, jsonify, request, send_file, send_from_directory, abort
from flask_cors import CORS
from flask_socketio import SocketIO, join_room
from werkzeug.utils import secure_filename

from config import ROOT_DIR, UPLOAD_DIR, RESULT_DIR, TEMP_DIR, MAX_UPLOAD_MB, ENGINE_EXE, SEVEN_ZIP_PATH
from engine_bridge import EngineManager


app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024
CORS(app, resources={r"/api/*": {"origins": "*"}})

socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")
engine_manager = EngineManager(socketio)


uploaded_files = {}


wordlists = {}


def _clean_dir_contents(folder: Path) -> dict:
    """Xóa sạch file sinh ra trong runtime nhưng giữ lại .gitkeep để zip vẫn có folder."""
    deleted_files = 0
    deleted_dirs = 0
    errors = []

    folder.mkdir(parents=True, exist_ok=True)

    for item in folder.iterdir():
        if item.name == ".gitkeep":
            continue

        try:
            if item.is_dir():
                shutil.rmtree(item)
                deleted_dirs += 1
            else:
                item.unlink()
                deleted_files += 1
        except Exception as exc:
            errors.append(f"{item}: {exc}")

    return {
        "folder": str(folder),
        "deleted_files": deleted_files,
        "deleted_dirs": deleted_dirs,
        "errors": errors,
    }


def clean_runtime_state(stop_running_jobs: bool = True) -> dict:
    """
    Reset sạch backend như trạng thái mới mở server:
    - kill toàn bộ engine process còn chạy
    - xóa RAM state: uploaded_files, wordlists, jobs
    - xóa file runtime trong uploads/results/temp
    """
    stopped_jobs = 0
    if stop_running_jobs:
        stopped_jobs = engine_manager.stop_all_jobs()
    else:
        engine_manager.clear_finished_jobs()

    uploaded_files.clear()
    wordlists.clear()

    cleanup = [
        _clean_dir_contents(UPLOAD_DIR),
        _clean_dir_contents(RESULT_DIR),
        _clean_dir_contents(TEMP_DIR),
    ]

    return {
        "stopped_jobs": stopped_jobs,
        "cleanup": cleanup,
    }


ALLOWED_ARCHIVE_EXTS = {
    ".zip", ".7z", ".rar",
    ".tar", ".gz", ".tgz", ".bz2", ".xz", ".wim", ".001",
}
ALLOWED_WORDLIST_EXTS = {".txt", ".lst", ".dict"}


def allowed_archive(filename: str) -> bool:
    name = (filename or "").lower().strip()
    if not name:
        return False

    suffixes = Path(name).suffixes
    if not suffixes:
        return False

    if suffixes[-1] in ALLOWED_ARCHIVE_EXTS:
        return True

    if len(suffixes) >= 2:
        combo = "".join(suffixes[-2:])
        if combo in {".tar.gz", ".tar.bz2", ".tar.xz", ".zip.001"}:
            return True

    return False


def allowed_wordlist(filename: str) -> bool:
    return Path(filename or "").suffix.lower() in ALLOWED_WORDLIST_EXTS


def build_charset(data: dict) -> str:
    charset = ""
    if data.get("lower"):
        charset += "abcdefghijklmnopqrstuvwxyz"
    if data.get("upper"):
        charset += "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    if data.get("digits"):
        charset += "0123456789"
    if data.get("special"):
        charset += "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"

    custom = data.get("custom") or ""
    for ch in custom:
        if ch not in charset:
            charset += ch

    return charset


def calc_total(charset_len: int, min_len: int, max_len: int) -> int:
    if charset_len <= 0 or min_len <= 0 or max_len < min_len:
        return 0
    total = 0
    for length in range(min_len, max_len + 1):
        total += charset_len ** length
    return total


def candidate_index_from_value(charset: str, value: str) -> int:
    """Đổi start value thành vị trí trong bộ charset hiện tại."""
    base = len(charset)
    idx = 0
    for ch in value:
        pos = charset.find(ch)
        if pos < 0:
            raise ValueError(f"Ký tự '{ch}' không nằm trong charset đã chọn.")
        idx = idx * base + pos
    return idx


def calc_remaining_total(charset_len: int, min_len: int, max_len: int, start_value: str, charset: str) -> int:
    if not start_value:
        return calc_total(charset_len, min_len, max_len)

    start_len = len(start_value)
    if start_len > max_len:
        return 0

    start_index = candidate_index_from_value(charset, start_value)
    total = 0
    for length in range(start_len, max_len + 1):
        part = charset_len ** length
        if length == start_len:
            part = max(0, part - start_index)
        total += part
    return total


def save_upload(storage_file, prefix: str):
    original_name = storage_file.filename or "uploaded_file"
    safe_original = secure_filename(original_name)
    suffix = Path(safe_original).suffix.lower() or ".bin"

    file_id = str(uuid.uuid4())
    saved_name = f"{prefix}_{file_id}{suffix}"
    filepath = UPLOAD_DIR / saved_name
    storage_file.save(filepath)
    return file_id, filepath, safe_original, saved_name


def _safe_download_name(name: str, fallback: str) -> str:
    safe = secure_filename(name or "")
    return safe or fallback


def _safe_zip_member_name(member: str) -> str:
    """Chỉ lấy basename trong zip backup để tránh path traversal."""
    normalized = str(member or "").replace("\\", "/")
    return Path(normalized).name


def _find_backup_member(zf: zipfile.ZipFile, prefix: str) -> str | None:
    prefix = prefix.rstrip("/") + "/"
    for name in zf.namelist():
        normalized = name.replace("\\", "/")
        if normalized.startswith(prefix) and not normalized.endswith("/"):
            return name
    return None


def _copy_zip_member_to_uploads(zf: zipfile.ZipFile, member: str, prefix: str, original_name: str):
    original_safe = _safe_download_name(
        original_name or _safe_zip_member_name(member), f"{prefix}.bin")
    suffix = Path(original_safe).suffix.lower() or ".bin"
    file_id = str(uuid.uuid4())
    saved_name = f"{prefix}_{file_id}{suffix}"
    dest = UPLOAD_DIR / saved_name

    with zf.open(member, "r") as src, dest.open("wb") as out:
        shutil.copyfileobj(src, out)

    return file_id, dest, original_safe, saved_name


STARTUP_CLEANUP = clean_runtime_state(stop_running_jobs=False)


FRONTEND_DIR = ROOT_DIR / "frontend"


@app.get("/")
def home():
    """Serve giao diện web để Electron chỉ cần mở http://127.0.0.1:5000."""
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.get("/api/health")
def api_health():
    return jsonify({
        "success": True,
        "ok": True,
        "name": "YSt Adaptive Tools Backend",
        "status": "running",
        "frontend_exists": FRONTEND_DIR.exists(),
        "frontend": str(FRONTEND_DIR),
        "engine_exists": ENGINE_EXE.exists(),
        "engine": str(ENGINE_EXE),
    })


@app.get("/api/info")
def api_info():
    return jsonify({
        "success": True,
        "name": "YSt Adaptive Tools Backend",
        "status": "running",
        "engine_exists": ENGINE_EXE.exists(),
        "engine": str(ENGINE_EXE),
        "sevenzip": str(SEVEN_ZIP_PATH),
        "api": {
            "upload": "/api/upload",
            "upload_wordlist_old": "/api/upload/wordlist",
            "upload_wordlist_new": "/api/upload-wordlist",
            "bruteforce": "/api/crack/bruteforce",
            "wordlist": "/api/crack/wordlist",
            "stop_old": "/api/stop",
            "stop_new": "/api/stop/<job_id>",
            "reset": "/api/reset",
            "status": "/api/status",
            "backup_export": "/api/backup/export",
            "backup_import": "/api/backup/import",
        },
    })


@app.get("/<path:filename>")
def frontend_static(filename):
    """Serve file frontend/css/js khi chạy qua Flask hoặc Electron."""
    normalized = (filename or "").replace("\\", "/").lstrip("/")
    if normalized.startswith("api/") or normalized.startswith("socket.io/") or ".." in Path(normalized).parts:
        abort(404)
    return send_from_directory(FRONTEND_DIR, normalized)


@app.get("/api/status")
def status():
    active = engine_manager.active_jobs()
    return jsonify({
        "success": True,
        "ok": True,
        "engine_exists": ENGINE_EXE.exists(),
        "engine": str(ENGINE_EXE),
        "sevenzip": str(SEVEN_ZIP_PATH),
        "active_jobs": active,
        "active_job_count": len(active),
        "uploaded_count": len(uploaded_files),
        "wordlist_count": len(wordlists),
        "runtime_dirs": {
            "uploads": str(UPLOAD_DIR),
            "results": str(RESULT_DIR),
            "temp": str(TEMP_DIR),
        },
    })


@app.post("/api/reset")
def reset_state():
    report = clean_runtime_state(stop_running_jobs=True)
    return jsonify({
        "success": True,
        "ok": True,
        "message": "Backend đã reset sạch như server mới chạy.",
        "active_jobs": engine_manager.active_jobs(),
        "uploaded_count": len(uploaded_files),
        "wordlist_count": len(wordlists),
        **report,
    })


@app.delete("/api/reset")
def reset_state_delete():
    return reset_state()


@app.post("/api/backup/export")
def export_backup():
    """Tạo file backup gồm archive gốc + wordlist nếu có + toàn bộ cấu hình UI/progress."""
    data = request.get_json(force=True, silent=True) or {}
    job_id = data.get("job_id") or data.get("file_id")
    filepath = uploaded_files.get(job_id)

    if not filepath or not Path(filepath).exists():
        return jsonify({"success": False, "error": "Chưa có target file để backup hoặc file upload đã bị reset."}), 400

    archive_original = _safe_download_name(
        data.get("archive_original_name") or data.get(
            "filename") or Path(filepath).name,
        Path(filepath).name,
    )

    if not allowed_archive(archive_original):

        archive_original = Path(filepath).name

    wordlist_filename = data.get(
        "wordlist_filename") or data.get("wordlist_name")
    wordlist_path = wordlists.get(
        wordlist_filename) if wordlist_filename else None
    include_wordlist = bool(wordlist_path and Path(wordlist_path).exists())
    wordlist_original = _safe_download_name(
        data.get("wordlist_original_name") or wordlist_filename or "wordlist.txt",
        "wordlist.txt",
    )

    created_at = datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    archive_member = f"archive/{archive_original}"
    wordlist_member = f"wordlist/{wordlist_original}" if include_wordlist else None

    manifest = {
        "app": "YSt Adaptive Tools",
        "kind": "yst_backup",
        "version": 1,
        "created_at": created_at,
        "job_id": job_id,
        "archive": {
            "member": archive_member,
            "original_name": archive_original,
            "size": Path(filepath).stat().st_size,
            "type": Path(archive_original).suffix.lower().lstrip("."),
        },
        "wordlist": {
            "member": wordlist_member,
            "original_name": wordlist_original,
            "size": Path(wordlist_path).stat().st_size if include_wordlist else 0,
        } if include_wordlist else None,
        "mode": data.get("mode") or "bruteforce",
        "ui": data.get("ui") or {},
        "progress": data.get("progress") or {},
        "resume_value": data.get("resume_value") or "",
        "note": "Import file này sẽ tự upload lại archive và điền mode/charset/min/max/start/progress vào UI.",
    }

    mem = io.BytesIO()
    with zipfile.ZipFile(mem, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(
            manifest, ensure_ascii=False, indent=2))
        zf.write(filepath, archive_member)
        if include_wordlist:
            zf.write(wordlist_path, wordlist_member)

    mem.seek(0)
    download_name = f"yst_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.ystbackup.zip"
    return send_file(
        mem,
        mimetype="application/zip",
        as_attachment=True,
        download_name=download_name,
        max_age=0,
    )


@app.post("/api/backup/import")
def import_backup():
    """Import backup: lấy archive/wordlist từ backup zip và khôi phục manifest cho frontend."""
    if "file" not in request.files:
        return jsonify({"success": False, "error": "Không thấy file backup upload."}), 400

    file = request.files["file"]
    if not file or not file.filename:
        return jsonify({"success": False, "error": "Chưa chọn file backup."}), 400

    raw = file.read()
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw), "r")
    except zipfile.BadZipFile:
        return jsonify({"success": False, "error": "File backup không phải zip hợp lệ."}), 400

    with zf:
        if "manifest.json" not in zf.namelist():
            return jsonify({"success": False, "error": "Backup thiếu manifest.json."}), 400

        try:
            manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        except Exception as exc:
            return jsonify({"success": False, "error": f"Không đọc được manifest.json: {exc}"}), 400

        if manifest.get("kind") not in ("yst_backup", None):
            return jsonify({"success": False, "error": "File backup không đúng loại của app này."}), 400

        archive_info = manifest.get("archive") or {}
        archive_member = archive_info.get(
            "member") or _find_backup_member(zf, "archive")
        if not archive_member or archive_member not in zf.namelist():
            return jsonify({"success": False, "error": "Backup thiếu target archive."}), 400

        archive_original = archive_info.get(
            "original_name") or _safe_zip_member_name(archive_member)
        if not allowed_archive(archive_original):
            return jsonify({"success": False, "error": "Target archive trong backup có định dạng chưa hỗ trợ."}), 400

        job_id, archive_path, archive_original, archive_saved = _copy_zip_member_to_uploads(
            zf, archive_member, "archive", archive_original
        )
        uploaded_files[job_id] = str(archive_path)

        imported_wordlist_name = None
        wordlist_info = manifest.get("wordlist") or None
        if wordlist_info:
            wl_member = wordlist_info.get(
                "member") or _find_backup_member(zf, "wordlist")
            wl_original = wordlist_info.get(
                "original_name") or _safe_zip_member_name(wl_member or "wordlist.txt")
            if wl_member and wl_member in zf.namelist() and allowed_wordlist(wl_original):
                wl_id, wl_path, wl_original, wl_saved = _copy_zip_member_to_uploads(
                    zf, wl_member, "wordlist", wl_original
                )
                wordlists[wl_original] = str(wl_path)
                wordlists[wl_saved] = str(wl_path)
                wordlists[wl_id] = str(wl_path)
                imported_wordlist_name = wl_original

    return jsonify({
        "success": True,
        "ok": True,
        "message": "Import backup thành công.",
        "job_id": job_id,
        "file_id": job_id,
        "filename": archive_original,
        "saved_as": archive_saved,
        "size": archive_path.stat().st_size,
        "type": Path(archive_original).suffix.lower().lstrip("."),
        "wordlist_filename": imported_wordlist_name,
        "manifest": manifest,
    })


@app.post("/api/upload")
def upload_archive():
    if "file" not in request.files:
        return jsonify({"success": False, "error": "Không thấy file upload."}), 400

    file = request.files["file"]
    if not file or not file.filename:
        return jsonify({"success": False, "error": "Chưa chọn file."}), 400

    if not allowed_archive(file.filename):
        return jsonify({
            "success": False,
            "error": "Định dạng chưa hỗ trợ. Hãy upload .zip, .7z, .rar, .tar.gz, .gz, .bz2, .xz, .wim hoặc .zip.001.",
        }), 400

    job_id, filepath, original_name, saved_name = save_upload(file, "archive")
    uploaded_files[job_id] = str(filepath)

    return jsonify({
        "success": True,
        "ok": True,
        "job_id": job_id,
        "file_id": job_id,
        "filename": original_name,
        "saved_as": saved_name,
        "size": filepath.stat().st_size,
        "type": Path(original_name).suffix.lower().lstrip("."),
    })


@app.post("/api/upload/wordlist")
def upload_wordlist_old():
    return upload_wordlist()


@app.post("/api/upload-wordlist")
def upload_wordlist():
    if "file" not in request.files:
        return jsonify({"success": False, "error": "Không thấy wordlist upload."}), 400

    file = request.files["file"]
    if not file or not file.filename:
        return jsonify({"success": False, "error": "Chưa chọn wordlist."}), 400

    if not allowed_wordlist(file.filename):
        return jsonify({"success": False, "error": "Wordlist chỉ hỗ trợ .txt, .lst hoặc .dict."}), 400

    wl_id, filepath, original_name, saved_name = save_upload(file, "wordlist")

    wordlists[original_name] = str(filepath)
    wordlists[saved_name] = str(filepath)
    wordlists[wl_id] = str(filepath)

    return jsonify({
        "success": True,
        "ok": True,
        "wordlist_id": wl_id,
        "filename": original_name,
        "saved_as": saved_name,
        "size": filepath.stat().st_size,
    })


@app.post("/api/crack/bruteforce")
def start_bruteforce():
    data = request.get_json(force=True, silent=True) or {}

    job_id = data.get("job_id") or data.get("file_id")
    filepath = uploaded_files.get(job_id)
    if not filepath:
        return jsonify({"success": False, "error": "Job/File ID không tồn tại. Hãy upload lại file."}), 400

    charset = data.get("charset") or build_charset(data)
    min_len = int(data.get("min_len") or 1)
    max_len = int(data.get("max_len") or min_len)
    workers = int(data.get("workers") or 4)
    start_value = str(data.get("start_value")
                      or data.get("start_from") or "").strip()

    if not charset:
        return jsonify({"success": False, "error": "Charset trống. Hãy chọn a-z/A-Z/0-9/special hoặc nhập custom."}), 400

    if start_value:

        if max_len < 1:
            return jsonify({"success": False, "error": "Max length không hợp lệ."}), 400
        if len(start_value) > max_len:
            return jsonify({"success": False, "error": "Start value dài hơn Max length. Hãy tăng Max length hoặc sửa Start value."}), 400
        min_len = len(start_value)
        try:
            total = calc_remaining_total(
                len(charset), min_len, max_len, start_value, charset)
        except ValueError as exc:
            return jsonify({"success": False, "error": str(exc)}), 400
    else:
        if min_len < 1 or max_len < min_len:
            return jsonify({"success": False, "error": "Min/max length không hợp lệ."}), 400
        total = calc_total(len(charset), min_len, max_len)

    try:
        engine_manager.start_bruteforce(
            job_id=job_id,
            filepath=filepath,
            charset=charset,
            min_len=min_len,
            max_len=max_len,
            workers=workers,
            start_value=start_value,
        )
        return jsonify({
            "success": True,
            "ok": True,
            "job_id": job_id,
            "total_combinations": total,
            "charset_length": len(charset),
            "start_value": start_value,
        })
    except Exception as exc:
        return jsonify({"success": False, "error": str(exc)}), 500


@app.post("/api/crack/wordlist")
def start_wordlist():
    data = request.get_json(force=True, silent=True) or {}

    job_id = data.get("job_id") or data.get("file_id")
    filepath = uploaded_files.get(job_id)
    if not filepath:
        return jsonify({"success": False, "error": "Job/File ID không tồn tại."}), 400

    wordlist_key = data.get("wordlist_filename") or data.get("wordlist_id")
    wordlist_path = wordlists.get(wordlist_key)
    if not wordlist_path:
        return jsonify({"success": False, "error": "Wordlist không tồn tại. Hãy upload lại wordlist."}), 400

    workers = int(data.get("workers") or 4)

    try:
        engine_manager.start_wordlist(
            job_id=job_id,
            filepath=filepath,
            wordlist_path=wordlist_path,
            workers=workers,
        )
        return jsonify({"success": True, "ok": True, "job_id": job_id})
    except Exception as exc:
        return jsonify({"success": False, "error": str(exc)}), 500


@app.post("/api/stop")
def stop_job_old():
    data = request.get_json(force=True, silent=True) or {}
    job_id = data.get("job_id")
    if not job_id:
        return jsonify({"success": False, "error": "Thiếu job_id."}), 400
    ok = engine_manager.stop_job(job_id)
    return jsonify({"success": ok, "ok": ok})


@app.post("/api/stop/<job_id>")
def stop_job_new(job_id):
    ok = engine_manager.stop_job(job_id)
    return jsonify({"success": ok, "ok": ok})


@socketio.on("join")
def on_join(data):
    job_id = (data or {}).get("job_id")
    if job_id:
        join_room(job_id)
        socketio.emit("engine_log", {
            "job_id": job_id,
            "message": f"Joined room {job_id}",
        }, room=job_id)


if __name__ == "__main__":
    print("BRUTE-FORCE ATTACK Backend running at http://localhost:5000")
    print(f"Engine: {ENGINE_EXE} | exists={ENGINE_EXE.exists()}")
    print(f"7-Zip: {SEVEN_ZIP_PATH}")
    socketio.run(app, host="127.0.0.1", port=5000,
                 debug=False, allow_unsafe_werkzeug=True)
