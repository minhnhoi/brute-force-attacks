import os
import subprocess
import threading
import time
import uuid
from typing import Dict, Optional

from config import ENGINE_EXE, SEVEN_ZIP_PATH, WINRAR_PATH, UNRAR_PATH


class EngineManager:
    """
    Bridge giữa Flask/SocketIO và engine.exe.

    V4:
    - .zip/.7z và các archive khác: ưu tiên 7z.exe.
    - .rar: ưu tiên UnRAR.exe, sau đó WinRAR.exe, sau đó fallback 7z.exe.
    - Stop dùng taskkill /T /F trên Windows để kill cả engine.exe và process con.
    """

    def __init__(self, socketio):
        self.socketio = socketio
        self.jobs: Dict[str, dict] = {}
        self.lock = threading.RLock()

    def active_jobs(self):
        """
        Trả về job còn đang chạy thật sự.

        Trước đây dict jobs có thể giữ lại thông số cũ nếu process đã chết
        nhưng chưa được dọn. Hàm này prune luôn các job đã kết thúc để
        /api/status nhìn giống server sạch hơn.
        """
        with self.lock:
            stale_ids = []
            result = {}

            for job_id, info in self.jobs.items():
                proc: Optional[subprocess.Popen] = info.get("process")
                really_running = bool(
                    info.get("running", False)) and proc is not None and proc.poll() is None

                if not really_running:
                    stale_ids.append(job_id)
                    continue

                result[job_id] = {
                    "running": True,
                    "mode": info.get("mode"),
                    "file": info.get("file"),
                    "started_at": info.get("started_at"),
                    "pid": info.get("pid"),
                }

            for job_id in stale_ids:
                self.jobs.pop(job_id, None)

            return result

    def stop_all_jobs(self) -> int:
        """Kill toàn bộ process đang chạy và xóa sạch thông tin job trong RAM."""
        with self.lock:
            items = list(self.jobs.items())

        stopped = 0
        for job_id, job in items:
            proc: Optional[subprocess.Popen] = job.get("process")
            job["running"] = False
            if proc and proc.poll() is None:
                self._kill_process_tree(proc)
                stopped += 1
            self.socketio.emit("stopped", {
                "job_id": job_id,
                "tried": job.get("last_tried", 0),
                "elapsed": round(time.time() - job.get("started_at", time.time()), 2),
                "message": "Job stopped by clean reset.",
            }, room=job_id)

        with self.lock:
            self.jobs.clear()

        return stopped

    def clear_finished_jobs(self) -> int:
        """Xóa các job đã kết thúc khỏi RAM, không đụng process còn chạy."""
        removed = 0
        with self.lock:
            for job_id, info in list(self.jobs.items()):
                proc: Optional[subprocess.Popen] = info.get("process")
                if proc is None or proc.poll() is not None or not info.get("running", False):
                    self.jobs.pop(job_id, None)
                    removed += 1
        return removed

    def start_bruteforce(
        self,
        filepath: str,
        charset: str,
        min_len: int,
        max_len: int,
        workers: int = 8,
        job_id: Optional[str] = None,
        start_value: str = "",
    ) -> str:
        job_id = job_id or str(uuid.uuid4())

        cmd = [
            str(ENGINE_EXE),
            "--mode", "brute",
            "--file", str(filepath),
            "--charset", str(charset),
            "--min", str(min_len),
            "--max", str(max_len),
            "--workers", str(workers),
            "--sevenzip", str(SEVEN_ZIP_PATH),
            "--winrar", str(WINRAR_PATH),
            "--unrar", str(UNRAR_PATH),
        ]

        if start_value:
            cmd.extend(["--start-value", str(start_value)])

        self._start_process(job_id, cmd, mode="bruteforce", filepath=filepath)
        return job_id

    def start_wordlist(
        self,
        filepath: str,
        wordlist_path: str,
        workers: int = 8,
        job_id: Optional[str] = None,
    ) -> str:
        job_id = job_id or str(uuid.uuid4())

        cmd = [
            str(ENGINE_EXE),
            "--mode", "wordlist",
            "--file", str(filepath),
            "--wordlist", str(wordlist_path),
            "--workers", str(workers),
            "--sevenzip", str(SEVEN_ZIP_PATH),
            "--winrar", str(WINRAR_PATH),
            "--unrar", str(UNRAR_PATH),
        ]

        self._start_process(job_id, cmd, mode="wordlist", filepath=filepath)
        return job_id

    def stop_job(self, job_id: str) -> bool:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return False
            proc: subprocess.Popen = job.get("process")
            job["running"] = False

        if proc and proc.poll() is None:
            self._kill_process_tree(proc)

        self.socketio.emit("stopped", {
            "job_id": job_id,
            "tried": job.get("last_tried", 0) if job else 0,
            "elapsed": round(time.time() - job.get("started_at", time.time()), 2) if job else 0,
            "message": "Job stopped by user.",
        }, room=job_id)
        self._finish_job(job_id)
        return True

    def _start_process(self, job_id: str, cmd: list, mode: str, filepath: str):
        if not ENGINE_EXE.exists():
            raise FileNotFoundError(
                f"Không thấy engine.exe tại: {ENGINE_EXE}. Hãy vào thư mục engine và build engine trước."
            )

        with self.lock:
            if job_id in self.jobs and self.jobs[job_id].get("running"):
                raise RuntimeError(
                    "Job này đang chạy rồi. Hãy stop trước khi chạy lại.")

        creationflags = 0
        if os.name == "nt":
            creationflags = subprocess.CREATE_NEW_PROCESS_GROUP

        proc = subprocess.Popen(
            cmd,
            cwd=str(ENGINE_EXE.parent),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            creationflags=creationflags,
        )

        with self.lock:
            self.jobs[job_id] = {
                "running": True,
                "mode": mode,
                "file": str(filepath),
                "started_at": time.time(),
                "process": proc,
                "pid": proc.pid,
                "last_tried": 0,
            }

        self.socketio.emit("started", {
            "job_id": job_id,
            "mode": mode,
            "message": "Engine started.",
            "pid": proc.pid,
            "sevenzip": str(SEVEN_ZIP_PATH),
            "winrar": str(WINRAR_PATH),
            "unrar": str(UNRAR_PATH),
        }, room=job_id)

        thread = threading.Thread(
            target=self._reader_loop, args=(job_id, proc), daemon=True)
        thread.start()

    def _reader_loop(self, job_id: str, proc: subprocess.Popen):
        try:
            assert proc.stdout is not None

            for raw_line in proc.stdout:
                line = raw_line.strip()
                if not line:
                    continue

                payload = self._parse_engine_line(line)
                payload["job_id"] = job_id
                payload["raw"] = line

                event = payload.pop("_event", "engine_log")

                with self.lock:
                    job = self.jobs.get(job_id)
                    if job and "tried" in payload:
                        job["last_tried"] = payload.get("tried", 0)

                if event == "engine_error":
                    self.socketio.emit("error", payload, room=job_id)
                else:
                    self.socketio.emit(event, payload, room=job_id)

                if event in ("found", "not_found", "engine_error"):
                    break

            code = proc.wait()

            with self.lock:
                running = self.jobs.get(job_id, {}).get("running", False)

            if running and code != 0:

                unsigned_code = code if code >= 0 else code + (1 << 32)
                if unsigned_code == 0xC0000135:
                    msg = (
                        "Engine.exe không chạy được vì thiếu DLL runtime của MinGW "
                        "(0xC0000135 / 3221225781). Hãy build lại engine bằng "
                        "engine\\build_static.bat rồi đóng gói lại app, hoặc copy các DLL "
                        "libstdc++-6.dll, libgcc_s_seh-1.dll, libwinpthread-1.dll cạnh engine.exe."
                    )
                else:
                    msg = (
                        f"Engine exited with code {code}. "
                        f"Kiểm tra engine.exe / 7z / WinRAR / UnRAR paths."
                    )
                self.socketio.emit(
                    "error", {"job_id": job_id, "message": msg}, room=job_id)

        except Exception as exc:
            self.socketio.emit(
                "error", {"job_id": job_id, "message": str(exc)}, room=job_id)
        finally:
            self._finish_job(job_id)

    def _parse_engine_line(self, line: str) -> dict:
        if line.startswith("PROGRESS "):
            return {"_event": "progress", **self._parse_kv(line[len("PROGRESS "):])}
        if line.startswith("FOUND "):
            return {"_event": "found", **self._parse_kv(line[len("FOUND "):])}
        if line.startswith("NOT_FOUND "):
            return {"_event": "not_found", **self._parse_kv(line[len("NOT_FOUND "):])}
        if line.startswith("STARTED "):
            return {"_event": "started", **self._parse_kv(line[len("STARTED "):])}
        if line.startswith("ERROR "):
            data = self._parse_kv(line[len("ERROR "):])
            if "message" not in data:
                data["message"] = line
            return {"_event": "engine_error", **data}
        return {"_event": "engine_log", "message": line}

    def _parse_kv(self, text: str) -> dict:
        result = {}
        parts = text.split()
        for part in parts:
            if "=" not in part:
                continue
            key, value = part.split("=", 1)
            result[key] = self._cast_value(value)
        return result

    def _cast_value(self, value: str):
        value = str(value).replace("%20", " ")
        if value.lower() in ("true", "false"):
            return value.lower() == "true"
        try:
            if "." in value:
                return float(value)
            return int(value)
        except Exception:
            return value

    def _kill_process_tree(self, proc: subprocess.Popen):
        if os.name == "nt":
            try:
                subprocess.run(
                    ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )
                return
            except Exception:
                pass
        try:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
        except Exception:
            pass

    def _finish_job(self, job_id: str):
        with self.lock:
            self.jobs.pop(job_id, None)
