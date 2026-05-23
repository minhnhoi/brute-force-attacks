import os
import shutil
from pathlib import Path


def _root_dir() -> Path:
    """Root project/app folder.

    Dev: project root.
    Electron packaged: resources/app, passed from electron/main.js via YST_APP_ROOT.
    PyInstaller backend exe: still uses YST_APP_ROOT so uploads/frontend/engine stay beside app files.
    """
    env_root = os.getenv("YST_APP_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


ROOT_DIR = _root_dir()
BASE_DIR = ROOT_DIR / "backend"


def _runtime_dir() -> Path:
    """Folder ghi dữ liệu runtime.

    Dev: vẫn ghi trong project như cũ.
    Electron packaged: electron/main.js truyền YST_RUNTIME_DIR trỏ về userData
    để tránh lỗi quyền ghi khi app nằm trong Program Files/resources/app.
    """
    env_runtime = os.getenv("YST_RUNTIME_DIR")
    if env_runtime:
        return Path(env_runtime).resolve()
    return ROOT_DIR


RUNTIME_DIR = _runtime_dir()
RUNTIME_BACKEND_DIR = RUNTIME_DIR / "backend"

UPLOAD_DIR = RUNTIME_BACKEND_DIR / "uploads"
RESULT_DIR = RUNTIME_BACKEND_DIR / "results"
TEMP_DIR = RUNTIME_BACKEND_DIR / "temp"
LOG_DIR = RUNTIME_DIR / "logs"

ENGINE_EXE = ROOT_DIR / "engine" / "engine.exe"


def _detect_exe(env_name: str, command_names: list[str], candidates: list[Path]) -> str:
    """
    Auto-detect executable path.

    Priority:
    1. Environment variable
    2. PATH
    3. Common install folders
    4. Empty string / fallback command
    """
    env_value = os.getenv(env_name)
    if env_value:
        return env_value

    for cmd in command_names:
        found = shutil.which(cmd)
        if found:
            return found

    for candidate in candidates:
        if candidate.exists():
            return str(candidate)

    return command_names[0] if command_names else ""


SEVEN_ZIP_PATH = _detect_exe(
    "SEVEN_ZIP_PATH",
    ["7z.exe", "7z"],
    [
        ROOT_DIR / "tools" / "7z" / "7z.exe",
        ROOT_DIR / "7z.exe",
        Path(r"C:\Program Files\7-Zip\7z.exe"),
        Path(r"C:\Program Files (x86)\7-Zip\7z.exe"),
    ],
)

WINRAR_PATH = _detect_exe(
    "WINRAR_PATH",
    ["WinRAR.exe", "winrar"],
    [
        Path(r"C:\Program Files\WinRAR\WinRAR.exe"),
        Path(r"C:\Program Files (x86)\WinRAR\WinRAR.exe"),
    ],
)

UNRAR_PATH = _detect_exe(
    "UNRAR_PATH",
    ["UnRAR.exe", "unrar"],
    [
        Path(r"C:\Program Files\WinRAR\UnRAR.exe"),
        Path(r"C:\Program Files (x86)\WinRAR\UnRAR.exe"),
    ],
)

MAX_UPLOAD_MB = 500

for folder in [UPLOAD_DIR, RESULT_DIR, TEMP_DIR, LOG_DIR]:
    folder.mkdir(parents=True, exist_ok=True)
