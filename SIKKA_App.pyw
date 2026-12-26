import os
import socket
import subprocess
import sys
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = 8765
CREATE_NO_WINDOW = 0x08000000


def is_server_up():
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=0.6):
            return True
    except OSError:
        return False


def ensure_backend():
    if is_server_up():
        return
    py_exe = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    if not os.path.exists(py_exe):
        py_exe = sys.executable
    subprocess.Popen(
        [py_exe, "-X", "utf8", os.path.join(BASE_DIR, "server.py")],
        cwd=BASE_DIR,
        creationflags=CREATE_NO_WINDOW,
    )
    for _ in range(25):
        if is_server_up():
            break
        time.sleep(0.2)


def find_app_host():
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return None


def launch_window(path="/?mode=standalone", width=435, height=870, profile_name="sikka_mobile_window"):
    ensure_backend()
    url = f"http://127.0.0.1:{PORT}{path}"
    exe = find_app_host()
    if exe:
        profile_dir = os.path.join(BASE_DIR, ".app_profiles", profile_name)
        os.makedirs(profile_dir, exist_ok=True)
        subprocess.Popen(
            [
                exe,
                f"--app={url}",
                f"--user-data-dir={profile_dir}",
                f"--window-size={width},{height}",
                "--no-first-run",
                "--no-default-browser-check",
            ]
        )
    else:
        os.startfile(url)


if __name__ == "__main__":
    launch_window("/?mode=standalone", 435, 870, "sikka_user_app")
