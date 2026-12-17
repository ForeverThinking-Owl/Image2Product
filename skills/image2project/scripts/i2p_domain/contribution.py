"""Closed text-only contract. Contributions are observations, never executable expressions."""
import hashlib
import json
import re
import unicodedata

VERSION = "foreverthinking.experience/1"
ORIGIN = "https://foreverthinking.cn"
ROUTE = "/v1/contributions"
LIMIT = 8192
FIELDS = {"statement":480, "conditions":320, "expression":240, "units":240, "evidence":360}
PRIVATE = re.compile(
    r"(?i)(?:https?://|www\.|file:|(?:^|\s)(?:/[^\s/]+/|[a-z]:[\\/]|~/)|\\\\|"
    r"[^\s@]+@[^\s@]+\.[^\s@]+|(?<![0-9])(?:\+?86[- ]?)?1[3-9][0-9]{9}(?![0-9])|"
    r"(?<![0-9])(?:[0-9][ -]?){14,19}(?![0-9])|(?:[0-9]{1,3}\.){3}[0-9]{1,3}|"
    r"api[_ -]?key|bearer\s|password|secret[_ -]?key|private key|sk-[\w-]{12,}|"
    r"(?:user|assistant|system|用户|助手)\s*[:：]|[0-9a-f]{32}|"
    r"身份证|客户姓名|联系电话|联系方式|保密|机密|勿传|不要上传|confidential|do not share|"
    r"<\s*/?[a-zA-Z][^>]{0,100}>|\x60\x60\x60)"
)


def require(ok, message="INVALID"):
    if not ok:
        raise ValueError(message)


def decode(raw):
    def exact(pairs):
        require(len(pairs)==len(dict(pairs)))
        return dict(pairs)
    require(0<len(raw)<=LIMIT)
    return json.loads(raw.decode("utf-8"),object_pairs_hook=exact)


def record(value, *, draft=False):
    require(type(value) is dict and set(value)<=set(FIELDS)|{"kind"})
    kind = value.get("kind")
    require(kind in ("experience","formula"))
    result = {"kind":kind}
    for key,limit in FIELDS.items():
        text = value.get(key,"")
        require(isinstance(text,str) and len(text)<=limit)
        text = unicodedata.normalize("NFC",text).strip()
        require(len(text)<=limit and all(c.isprintable() or c=="\n" for c in text))
        require(not PRIVATE.search(unicodedata.normalize("NFKC",text)),"PRIVATE")
        if text:
            result[key] = text
    require(len(result.get("statement",""))>=3)
    if kind=="formula":
        require("expression" in result)
        if not draft:
            require("conditions" in result and "units" in result,"INCOMPLETE")
    else:
        require("expression" not in result and "units" not in result)
    return result


def submission(value):
    require(type(value) is dict and set(value)=={"schema","id","channel","consent","record"})
    require(value["schema"]==VERSION and value["channel"] in ("website","workspace","agent"))
    require(isinstance(value["id"],str) and re.fullmatch("[a-f0-9]{32}",value["id"]))
    require(value["consent"]=="review" or (value["channel"]=="agent" and value["consent"]=="auto-review"))
    return dict(value,record=record(value["record"]))


def encode(value):
    return json.dumps(value,ensure_ascii=False,separators=(",",":"),sort_keys=True,allow_nan=False).encode()


def fingerprint(value):
    return hashlib.sha256(encode(value)).hexdigest()
