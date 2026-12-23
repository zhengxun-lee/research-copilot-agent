from __future__ import annotations

from functools import lru_cache
import json
from pathlib import Path
from typing import Optional, Union

from config import KNOWLEDGE_BASE_PATH


def _build_chunk_index(items: list[dict]) -> dict[str, dict]:
    """Map ``chunk_id`` → chunk dict for O(1) neighbour lookups.

    Skips items without a chunk_id so we don't pollute the index with
    legacy / malformed entries.
    """
    index: dict[str, dict] = {}
    for item in items:
        chunk_id = item.get("chunk_id")
        if chunk_id:
            index[chunk_id] = item
    return index


def load_knowledge_base(path: Optional[Union[str, Path]] = None) -> list[dict]:
    """Load the knowledge base from *path* (defaults to ``KNOWLEDGE_BASE_PATH``).

    Results are cached by file signature so repeated calls during the same
    process are cheap.  Call :func:`clear_knowledge_base_cache` after writing
    a new knowledge base to force a re-read.
    """
    return _snapshot(path)[0]


def _snapshot(path):
    resolved = Path(path or KNOWLEDGE_BASE_PATH).resolve()
    try:
        stat = resolved.stat()
    except FileNotFoundError:
        raise FileNotFoundError(
            f"Knowledge base not found at {resolved}."
        ) from None
    return _read(resolved, stat.st_ino, stat.st_mtime_ns, stat.st_size)


# One cache entry owns both representations of a particular file. A concurrent
# request for a different conversation cannot replace its neighbour lookup.
@lru_cache(maxsize=4)
def _read(resolved, inode, modified, size):
    with resolved.open("r", encoding="utf-8") as file:
        raw_data = json.load(file)

    if isinstance(raw_data, dict):
        data = raw_data.get("chunks") or raw_data.get("items") or []
    elif isinstance(raw_data, list):
        data = raw_data
    else:
        data = []

    return data, _build_chunk_index(data)


def get_chunk_index(path: Optional[Union[str, Path]] = None) -> dict[str, dict]:
    """Get the neighbour lookup for this index, even after a different one was read."""
    try:
        return _snapshot(path)[1]
    except FileNotFoundError:
        # Results may come from a retriever with no local neighbour index.
        return {}


def clear_knowledge_base_cache():
    _read.cache_clear()
