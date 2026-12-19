"""Shared input and response checks. No network, storage of user text or provider keys."""
import json
import re
import unicodedata
from pathlib import Path

RULES = json.loads(Path(__file__).with_name('rules.json').read_text(encoding='utf-8'))
PATTERNS = {k: re.compile(RULES[k], re.I) for k in ('secret','private','injection','local_only')}

def normalize(text):
    return re.sub(r'[\u200b-\u200f\u202a-\u202e\u2060\ufeff]', '', unicodedata.normalize('NFKC', text)).strip()

def inspect(text):
    value = normalize(text)
    compact = re.sub(r'\s+', '', value)
    return {name for name, rx in PATTERNS.items() if rx.search(value) or rx.search(compact)}

def unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('duplicate field')
    return obj

def invalid(_):
    raise ValueError('non-finite number')

def read_object(raw, limit=None):
    size = len(raw.encode('utf-8')) if isinstance(raw,str) else len(raw)
    if size > (limit or RULES['max_bytes']):
        raise ValueError('oversize response')
    result = json.loads(raw,object_pairs_hook=unique,parse_constant=invalid)
    if not isinstance(result,dict):
        raise ValueError('expected an object')
    return result

def content(envelope):
    choice = envelope['choices'][0]
    if choice.get('finish_reason') not in (None,'stop'):
        raise ValueError('incomplete answer')
    raw = choice['message']['content']
    if not isinstance(raw,str):
        raise ValueError('missing content')
    return read_object(raw)

def allowed(obj, fields, required=()):
    if not isinstance(obj,dict) or not set(required) <= obj.keys() <= set(fields):
        raise ValueError('unexpected output fields')
    return obj
