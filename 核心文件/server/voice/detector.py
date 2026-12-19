"""Silero v6 on 32 ms frames. Each call owns independent recurrent state."""
import base64
import importlib.util
import json
from pathlib import Path
import sys
import time
import numpy as np
import onnxruntime as ort

assets = Path(importlib.util.find_spec('faster_whisper').origin).parent / 'assets'
options = ort.SessionOptions()
options.intra_op_num_threads = options.inter_op_num_threads = 1
session = ort.InferenceSession(str(assets / 'silero_vad_v6.onnx'), options,
                               providers=['CPUExecutionProvider'])
streams = {}

def scores(packet):
    now = time.monotonic()
    for name in list(streams):
        if now - streams[name][0] > 8:
            del streams[name]
    name, seq = packet['stream'], packet['seq']
    if name not in streams or streams[name][1] != seq:
        if len(streams) >= 16:
            del streams[next(iter(streams))]
        h = np.zeros((1, 1, 128), np.float32)
        c = np.zeros_like(h)
        context = np.zeros(64, np.float32)
    else:
        _, _, h, c, context = streams[name]
    pcm = np.frombuffer(base64.b64decode(packet['pcm'], validate=True), dtype='<i2')
    frames = (pcm.astype(np.float32) / 32768).reshape(-1, 512)
    # Keep the input scale stable across chunks and leave headroom for loud speech.
    frames = np.clip(frames * 2, -1, 1)
    preceding = np.vstack((context, frames[:-1, -64:]))
    output, h, c = session.run(None, {'input':np.concatenate((preceding, frames), axis=1), 'h':h, 'c':c})
    streams[name] = (now, seq+1, h, c, frames[-1, -64:].copy())
    return np.round(output.flatten(), 4).tolist()

for line in sys.stdin.buffer:
    item = {}
    try:
        item = json.loads(line)
        print(json.dumps({'id':item['id'], 'scores':scores(item)}), flush=True)
    except Exception:
        print(json.dumps({'id':item.get('id'), 'error':True}), flush=True)
