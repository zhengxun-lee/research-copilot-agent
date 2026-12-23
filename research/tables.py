"""Geometry-based lookup of a column in text PDFs. Never silently pick a best score."""

from __future__ import annotations

import re
import unicodedata

import pdfplumber

NUMBER = re.compile(r"[+−-]?(?:\d+(?:\.\d+)?|\.\d+)%?")
CAPTION = re.compile(r"^(?:Table|表)\s*([A-Za-z]?\d+(?:\.\d+)?)[.:：\s]", re.I)
SPLIT = re.compile(r"\b(dev(?:elopment)?|validation|test|train(?:ing)?)\b", re.I)


def norm(text):
    return re.sub(r"[\s‐‑–—_-]", "", unicodedata.normalize("NFKC", text).casefold())


def lines(page):
    words = page.extract_words(x_tolerance=1.5, y_tolerance=3)
    for w in words:
        w["x"] = (w["x0"] + w["x1"]) / 2
        w["y"] = (w["top"] + w["bottom"]) / 2
    rows = []
    for word in sorted(words, key=lambda w: w["y"]):
        if not rows or word["y"] - rows[-1][0]["y"] > 4:
            rows.append([])
        rows[-1].append(word)
    return [sorted(row, key=lambda w: w["x"]) for row in rows]


def join(words):
    return " ".join(w["text"] for w in words)


def score(word):
    return word["text"].rstrip("*†‡↑↓")


def nearby_caption(rows, start, end):
    choices = []
    for i in range(max(0, start - 6), min(len(rows), end + 6)):
        text = join(rows[i])
        match = CAPTION.match(text)
        if match:
            choices.append((min(abs(i - start), abs(i - end)), match[1], text[:220]))
    return min(choices, default=(0, "", ""))[1:]


def split_hint(text):
    splits = {m[1].lower() for m in SPLIT.finditer(text)}
    return splits.pop() if len(splits) == 1 else ""


def page_results(page, number, header, method="", *, rows=None):
    if rows is None:
        rows = lines(page)
    for index, row in enumerate(rows):
        if len(row) < 2 or len(row) > 40:
            continue
        for heading in row:
            name = heading["text"].strip(":*↑↓")
            if norm(name) != norm(header):
                continue
            # The centres must align; never borrow a neighbouring value for a blank.
            gap = min(abs(w["x"] - heading["x"]) for w in row if w is not heading)
            radius = min(17, gap * 0.42)
            candidates = []
            group = ""
            for k in range(index + 1, min(index + 70, len(rows))):
                line = rows[k]
                text = join(line)
                if CAPTION.match(text) or line[0]["y"] - rows[k - 1][0]["y"] > 32:
                    break
                if any(norm(w["text"]) == norm(header) for w in line):
                    break
                numeric = [w for w in line if NUMBER.fullmatch(score(w))]
                if not numeric:
                    if split_hint(text) and len(text) < 110:
                        group = text
                    elif len(text) > 100 or (candidates and len(line) >= 5):
                        break
                    continue
                hits = [w for w in numeric if abs(w["x"] - heading["x"]) < radius]
                if len(hits) != 1:
                    continue
                value = hits[0]
                prefix = []
                for w in line:
                    if w is value or re.match(
                        r"^[+−-]?(?:\d+\.?\d*(?:[/e%]|$)|\.\d+)", score(w)
                    ):
                        break
                    if prefix and w["x0"] - prefix[-1]["x1"] > 18:
                        break
                    prefix.append(w)
                label = join(prefix)
                if not label or len(label) > 95 or len(text) > 300:
                    continue
                if len(numeric) < 2 and len(line) > 5:
                    continue
                candidates.append((k, value, label, text, group))
            if not candidates:
                continue
            table, caption = nearby_caption(rows, index, candidates[-1][0])
            for _, value, label, text, group in candidates:
                if method and norm(method) not in norm(label):
                    continue
                box = [
                    value["x0"] / page.width,
                    value["top"] / page.height,
                    value["x1"] / page.width,
                    value["bottom"] / page.height,
                ]
                if any(not 0 <= x <= 1 for x in box):
                    continue
                yield {
                    "page": number,
                    "table": table,
                    "caption": caption,
                    "method": label,
                    "header": name,
                    "value": score(value),
                    "group": group,
                    "split": split_hint(group or caption),
                    "row": text,
                    "box": [round(x, 6) for x in box],
                }


def lookup(path, header, method="", limit=100):
    results = []
    with pdfplumber.open(path) as pdf:
        for number, page in enumerate(pdf.pages, 1):
            try:
                for item in page_results(page, number, header, method):
                    results.append(item)
                    if len(results) >= limit:
                        return results
            finally:
                page.close()
    return results
