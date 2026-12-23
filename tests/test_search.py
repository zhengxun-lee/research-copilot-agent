"""Regression tests for the same FTS5 path used in the web workspace."""

from research import search


def catalog(tmp_path, data):
    docs = search.Catalog(tmp_path / "index.json", "first")
    docs.update(data)
    assert search.build(docs.index, docs, docs.version)
    return docs


def test_dominant_paper_does_not_hide_other_documents(tmp_path):
    docs = catalog(
        tmp_path,
        {
            "a": [
                {"content": f"accuracy accuracy {i}", "page": i + 1} for i in range(180)
            ],
            "b": [{"content": "accuracy " + "other " * 100}],
            "c": [{"content": "irrelevant"}],
        },
    )
    hits = search.retrieve(docs, ["a", "b", "c"], "accuracy", 6)
    assert [key for key, _ in hits] == ["a", "b", "a", "a", "a", "a"]
    assert search.retrieve(docs, ["c"], "accuracy", 6) == []
    assert search.retrieve(docs, ["a", "b"], "accuracy", 0) == []


def test_cache_respects_scope_generation_and_snapshot(tmp_path, monkeypatch):
    docs = catalog(
        tmp_path, {"a": [{"content": "GLUE one"}], "b": [{"content": "GLUE two"}]}
    )
    assert docs.ranked(["a"], "GLUE", 6) == [("a", docs["a"][0])]
    with monkeypatch.context() as patch:

        def unexpected(*args, **kwargs):
            raise AssertionError("cached query reopened SQLite")

        patch.setattr(search.sqlite3, "connect", unexpected)
        assert docs.ranked(["a"], "glue", 6) == [("a", docs["a"][0])]
    assert docs.ranked(["b"], "GLUE", 6) == [("b", docs["b"][0])]
    staged = tmp_path / "new.sqlite3"
    new = search.Catalog(tmp_path / "index.json", "second")
    new.update(docs)
    new["c"] = [{"content": "GLUE three"}]
    assert search.build(staged, new, new.version, previous=docs.index)
    staged.replace(docs.index)
    assert docs.ranked(["a"], "GLUE", 6) is None
    for key in new:
        assert new.ranked([key], "GLUE", 6) == [(key, new[key][0])]
    new.index.unlink()
    assert new.ranked(["c"], "GLUE", 6) is None


def test_ranked_results_never_cross_conversations(tmp_path):
    for name in ["alpha", "beta"]:
        (tmp_path / name).mkdir()
        docs = catalog(tmp_path / name, {"a": [{"content": name}]})
        assert bool(docs.ranked(["a"], "alpha", 6)) == (name == "alpha")
