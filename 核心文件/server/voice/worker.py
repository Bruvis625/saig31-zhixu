import os, sys, io, json, base64, re
from pathlib import Path

# Use the CUDA runtime bundled with the local synthesis environment when present.
root = Path(os.getenv("SAIG_TTS_HOME","C:/Aurabot/gpt-sovits"))
lib = root / "venv/Lib/site-packages/torch/lib"
if os.name == "nt" and lib.is_dir():
    dll_dir = os.add_dll_directory(str(lib))
    os.environ["PATH"] = str(lib) + os.pathsep + os.environ["PATH"]
os.environ["HF_HUB_OFFLINE"] = "1"

import av
import ctranslate2
import numpy as np
from faster_whisper import WhisperModel


def load(device):
    w = WhisperModel(os.getenv("ASR_MODEL", "medium"), device=device,
                     compute_type="int8_float16" if device == "cuda" else "int8",
                     local_files_only=True, cpu_threads=4)
    list(w.transcribe(np.zeros(16000, dtype=np.float32), language="zh", beam_size=1, temperature=0, max_new_tokens=4)[0])
    return w


def decode(blob):
    # Force a supported container so uploads cannot name a playlist or external file.
    if blob.startswith(b"RIFF") and blob[8:12] == b"WAVE":
        fmt = "wav"
    elif blob.startswith(b"\x1aE\xdf\xa3"):
        fmt = "matroska"
    elif blob.startswith(b"OggS"):
        fmt = "ogg"
    else:
        raise ValueError()
    chunks = []
    size = 0
    with av.open(io.BytesIO(blob), format=fmt) as stream:
        sampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in stream.decode(audio=0):
            for part in sampler.resample(frame):
                size += part.samples
                if size > 16000 * 45:
                    raise ValueError()
                chunks.append(part.to_ndarray().reshape(-1))
    audio = np.concatenate(chunks).astype(np.float32) / 32768
    if size < 3200:
        raise ValueError()
    # Raise quiet microphone input without amplifying digital silence.
    level = float(np.percentile(np.abs(audio), 99.8))
    if level < 0.0008:
        raise ValueError()
    if level < 0.12:
        audio = np.clip(audio * min(24, 0.12 / level), -1, 1)
    return audio


def simplified(text):
    if os.name != "nt" or not text:
        return text
    import ctypes
    out = ctypes.create_unicode_buffer(2 * len(text) + 1)
    count = ctypes.windll.kernel32.LCMapStringEx(
        "zh-CN", 0x02000000, text, -1, out, len(out), None, None, 0)
    return out.value if count else text


def credible(segments):
    text = ''.join(s.text for s in segments if (s.no_speech_prob < .63 or s.avg_logprob > -.50)
                   and s.avg_logprob > -1.0 and s.compression_ratio < 2.2).strip()
    text = simplified(text)
    compact = re.sub(r'[\W_]', '', text)
    if not compact or re.search(r'(.{2,8})\1{3,}', compact):
        return ''
    if re.fullmatch(r'(?:请勿模仿|字幕由.*提供|感谢观看|谢谢观看|请订阅|谢谢收看|感谢收看|討論主營業務人員規模日常流程和業務難點|讨论主营业务人员规模日常流程和业务难点)', compact):
        return ''
    return text


def recognize(data):
    audio = decode(data)
    if len(audio)<16000*6:
        # A short initial consonant or the last partial VAD frame can be lost at an edge.
        audio = np.pad(audio, (3200, 6400))
    # A prose initial_prompt was reproduced as a caller response on weak input.
    # Bias decoding toward business terms without providing a complete sentence to repeat.
    vocabulary = '门店、店长、订单、配送、签收、核对、排班、人工审核、差评、图纸、内网、外发'
    segments, info = model.transcribe(audio, language="zh", beam_size=3, hotwords=vocabulary,
        temperature=0, condition_on_previous_text=False, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500, "min_speech_duration_ms":120,
                        "threshold":0.25, "speech_pad_ms":350})
    if info.duration_after_vad < .12:
        return ''
    text = credible(segments)
    if re.sub(r'[\W_]', '', text) in re.sub(r'[\W_]', '', vocabulary) and len(text)>8:
        text = ''
    # A missed voice boundary can remove a short utterance entirely. Retry only
    # an audible clip, rejecting uncertain / repetitive decoder output.
    if not text and len(audio) <= 16000*7 and np.count_nonzero(np.abs(audio) > 0.015) > 2000:
        retry, _ = model.transcribe(audio, language="zh", beam_size=3,
            temperature=0, condition_on_previous_text=False, vad_filter=False)
        text = credible(s for s in retry if s.no_speech_prob < 0.55 and s.avg_logprob > -0.85)
    return text


if __name__ == "__main__":
    device = os.getenv("ASR_DEVICE") or ("cuda" if ctranslate2.get_cuda_device_count() else "cpu")
    try:
        model = load(device)
    except Exception:
        if device == "cpu":
            raise
        device = "cpu"
        model = load(device)
    print(json.dumps(dict(ready=device)), flush=True)
    for line in sys.stdin.buffer:
        try:
            print(json.dumps(dict(text=recognize(base64.b64decode(line)))), flush=True)
        except Exception:
            print('{"error":"AUDIO"}', flush=True)
        finally:
            del line
