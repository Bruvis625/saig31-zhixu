"""Run a private GPT-SoVITS instance when the shared service is absent."""
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile
import threading
import ctypes
import msvcrt
import time
import numpy  # Initialize before native DLL path changes in the upstream launcher.

base = Path(os.getenv("SAIG_TTS_HOME","C:/Aurabot/gpt-sovits")) / "GPT-SoVITS-main"
os.chdir(base)
sys.path[:0] = [str(base), str(base / "GPT_SoVITS")]
os.environ["NLTK_DATA"] = str(base / "runtime/nltk_data")
os.environ["HF_HUB_OFFLINE"] = "1"

with tempfile.TemporaryDirectory(prefix="saig31-") as tmp:
    os.environ["NUMBA_CACHE_DIR"] = tmp
    # Upstream saves resolved weights to its config at startup. Only edit a copy.
    config = Path(tmp) / "tts_infer.yaml"
    shutil.copyfile(base / "GPT_SoVITS/configs/tts_infer.yaml", config)
    def watch_parent():
        # Avoid holding a CRT file lock on stdin while native extensions load.
        pipe = ctypes.c_void_p(msvcrt.get_osfhandle(0))
        while ctypes.windll.kernel32.PeekNamedPipe(pipe, None, 0, None, None, None):
            time.sleep(1)
        shutil.rmtree(tmp, ignore_errors=True)
        os._exit(0)

    threading.Thread(target=watch_parent, daemon=True).start()
    sys.argv = ["api_v2.py", "-a", "127.0.0.1", "-p", "39881", "-c", str(config)]
    runpy.run_path(str(base / "api_v2.py"), run_name="__main__")
