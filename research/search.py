"""Persistent, document-filtered BM25 search for a single paper folder."""

from contextlib import closing
from functools import lru_cache
from pathlib import Path
import shutil
import sqlite3

from retrievers.keyword import KeywordRetriever
from retrievers.utils import tokenize


def signature(path):
    try:
        stat = Path(path).stat()
        return f"2:{stat.st_ino}:{stat.st_mtime_ns}:{stat.st_size}"
    except FileNotFoundError:
        return None


def tokens(text):
    return tokenize(text, for_query=True, remove_stopwords=True)


def current(index, version):
    if not version or index.is_symlink() or not index.is_file():
        return False
    try:
        with closing(sqlite3.connect(index.as_uri() + "?mode=ro", uri=True)) as db:
            return db.execute("SELECT version FROM metadata").fetchone() == (version,)
    except sqlite3.DatabaseError:
        return False


def build(target, docs, version, previous=None):
    """Stage changes in a private file. Unchanged uploads have immutable IDs."""
    if previous:
        shutil.copyfile(previous, target)
    with closing(sqlite3.connect(target)) as db, db:
        try:
            db.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5("
                "doc UNINDEXED, pos UNINDEXED, words, title)"
            )
        except sqlite3.OperationalError as exc:
            if "no such module: fts5" in str(exc):
                return False
            raise
        db.execute("CREATE TABLE IF NOT EXISTS metadata(version TEXT)")
        db.execute("DELETE FROM metadata")
        db.execute("INSERT INTO metadata VALUES (?)", (version,))
        # Each immutable upload occupies one contiguous rowid range. FTS5
        # can seek within this interval before scoring matches in other PDFs.
        db.execute(
            "CREATE TABLE IF NOT EXISTS spans(doc TEXT PRIMARY KEY, lo INTEGER, hi INTEGER)"
        )
        existing = {row[0] for row in db.execute("SELECT doc FROM spans")}
        offset = db.execute("SELECT coalesce(max(hi), 0) FROM spans").fetchone()[0]
        for key, items in docs.items():
            if key in existing or not items:
                continue
            titles = {}

            def rows():
                for pos, item in enumerate(items):
                    title = item.get("title", "")
                    if title not in titles:
                        titles[title] = " ".join(tokens(title))
                    yield offset + pos + 1, key, pos, " ".join(
                        tokens(item.get("content", ""))
                    ), titles[title]

            db.executemany(
                "INSERT INTO passages(rowid,doc,pos,words,title) VALUES (?,?,?,?,?)",
                rows(),
            )
            db.execute(
                "INSERT INTO spans VALUES (?,?,?)",
                (key, offset + 1, offset + len(items)),
            )
            offset += len(items)
    target.chmod(0o600)
    return True


class Catalog(dict):
    """The index may be replaced while a model is responding. Pin its generation."""

    def __init__(self, path, version):
        super().__init__()
        self.index = Path(path).absolute().with_name("search.sqlite3")
        self.version = version

    def ranked(self, ids, query, budget):
        words = tuple(dict.fromkeys(tokens(query)))[:48]
        if not words or not ids or budget <= 0:
            return []
        if not self.version or self.index.is_symlink():
            return None
        generation = signature(self.index)
        if not generation:
            return None
        try:
            rows = _positions(
                self.index, self.version, generation, tuple(ids), words, budget
            )
            return [(doc, self[doc][pos]) for doc, pos in rows]
        except (sqlite3.DatabaseError, IndexError, KeyError):
            return None


@lru_cache(maxsize=128)
def _positions(index, version, generation, ids, words, budget):
    """Cache only positions. Both the text snapshot and FTS file must match."""
    phrase = " OR ".join('"' + word.replace('"', '""') + '"' for word in words)
    limit = max(80, budget * 12)
    with closing(sqlite3.connect(index.as_uri() + "?mode=ro", uri=True)) as db:
        if db.execute("SELECT version FROM metadata").fetchone() != (version,):
            # Exceptions are never cached. The caller can use its text snapshot.
            raise sqlite3.DatabaseError("stale paper index")
        if len(ids) == 1:
            span = db.execute("SELECT lo,hi FROM spans WHERE doc=?", ids).fetchone()
            if not span:
                return ()
            return tuple(
                db.execute(
                    """SELECT doc,pos FROM passages WHERE passages MATCH ?
                   AND rowid BETWEEN ? AND ? AND doc=?
                   ORDER BY bm25(passages,0,0,1,0.35), rowid LIMIT ?""",
                    (phrase, *span, ids[0], limit),
                )
            )
        rows = []
        pending = set(ids)
        while pending:
            params = ",".join("?" for _ in pending)
            batch = db.execute(
                f"""SELECT doc,pos FROM passages WHERE passages MATCH ?
                    AND doc IN ({params})
                    ORDER BY bm25(passages,0,0,1,0.35), rowid LIMIT ?""",
                (phrase, *pending, limit),
            ).fetchall()
            # A long paper may occupy the entire window. Only the best
            # passage of each unseen paper can improve document coverage.
            for doc, pos in batch:
                if len(rows) < limit or doc in pending:
                    rows.append((doc, pos))
                pending.discard(doc)
            if len(batch) < limit or len(ids) - len(pending) >= budget:
                break
        return tuple(rows)


def retrieve(docs, ids, query, budget):
    ids = tuple(dict.fromkeys(ids))
    if not ids or budget <= 0:
        return []
    hits = docs.ranked(ids, query, budget) if isinstance(docs, Catalog) else None
    if hits is None:
        # Standalone/legacy data, a superseded snapshot or SQLite without FTS5.
        hits = [
            (doc, hit["item"])
            for doc in ids
            for hit in KeywordRetriever().search(query, top_k=budget, items=docs[doc])
        ]
    # Prefer coverage across papers, then across pages, then fill the budget.
    seen, pages, texts = set(), set(), set()
    groups = [[], [], []]
    for doc, item in hits:
        text = (item.get("content") or "").strip()
        if not text or (doc, text) in texts:
            continue
        texts.add((doc, text))
        page = (doc, item.get("page_number") or item.get("page") or 1)
        priority = 0 if doc not in seen else 1 if page not in pages else 2
        groups[priority].append((doc, item))
        seen.add(doc)
        pages.add(page)
        if len(seen) >= min(len(ids), budget) and len(pages) >= budget:
            break
    return (groups[0] + groups[1] + groups[2])[:budget]
