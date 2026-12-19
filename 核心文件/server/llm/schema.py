"""Validate untrusted model JSON without running any data-provided schema."""
import json, sys
from jsonschema import Draft202012Validator

from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from guard import read_object, content, allowed

try:
    body = json.loads(sys.stdin.buffer.read())
    answer = content(read_object(body['raw']))
    allowed(answer, [*body['fields'], 'next'])
    if len(json.dumps(answer,ensure_ascii=False))>1800:raise ValueError('oversize classification')
    fields = body['fields']
    props = {k: {'type':'integer','enum':body['ids']} for k in fields}
    props['next'] = {'type':'string','enum':fields[:7]}
    schema = {'type':'object','additionalProperties':False,'minProperties':1,
              'properties':props}
    Draft202012Validator(schema).validate(answer)
    print(json.dumps(answer,allow_nan=False))
except Exception:
    sys.exit(1)