"""Conservative citation/number checks. Matching a literal does not prove entailment."""

import re
import unicodedata
from decimal import Decimal

CITE = re.compile(r"\[(\d{1,6})\]")
VALUE = re.compile(
    r"(?<![\w.])([+−-]?\d+(?:\.\d+)?)(?:\s*(%|ms|s|gb|mb|个百分点|秒|毫秒)(?![a-z]))?(?![a-z\d])",
    re.I | re.ASCII,
)


def quantities(text):
    text = unicodedata.normalize("NFKC", CITE.sub("", text))
    for match in VALUE.finditer(text):
        amount = Decimal(match[1].replace("−", "-"))
        yield (amount, (match[2] or "").lower()), match[0].strip()


def check_claims(text, refs):
    checks = []
    for claim in re.split(r"(?<=[。！？；])|(?<=[.!?;])\s+|\n+", text):
        claim = claim.strip()
        if not claim or not re.search(r"[\w]", CITE.sub("", claim)):
            continue
        citations = list(dict.fromkeys(int(c) for c in CITE.findall(claim)))
        if not citations or any(not 1 <= i <= len(refs) for i in citations):
            checks.append(dict(text=claim, status="uncited", missing=[]))
            continue
        evidence = {q for i in citations for q, _ in quantities(refs[i - 1]["text"])}
        values = list(quantities(claim))
        missing = [s for q, s in values if q not in evidence]
        status = "missing" if missing else "matched" if values else "cited"
        checks.append(dict(text=claim, status=status, missing=missing))
    return checks
