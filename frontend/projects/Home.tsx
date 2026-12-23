import { useEffect, useRef, useState } from "react";
import { Plus, X, Search, FileText } from "lucide-react";
import { type Paper, getState } from "./data";

export function AddPapers({ id }: { id: string }) {
  return (
    <button
      type="button"
      className="rp-plus"
      aria-label="添加论文"
      title="上传 PDF"
      onClick={() => {
        document.getElementById("pdfImportDialog")!.dataset.project = id;
        document.getElementById("pdfUpload")!.click();
      }}
    >
      <Plus />
    </button>
  );
}

export function AttachDialog({
  exclude,
  close,
  add,
}: {
  exclude: string[];
  close: () => void;
  add: (papers: Paper[]) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [library, setLibrary] = useState<Paper[]>();
  const papers = library?.filter((p) => !exclude.includes(p.id)) || [];
  const [filter, setFilter] = useState("");
  const [selected, set] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    ref.current?.showModal();
    let active = true;
    getState("library")
      .then((data) => {
        if (active) setLibrary(data.papers);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const items = papers.filter((p) =>
    p.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <dialog ref={ref} className="rp-dialog rp-choose" onCancel={close}>
      <div className="rp-line">
        <h2>从论文库选择</h2>
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <p>所选论文会复制到当前对话，之后可以分别管理。</p>
      <label className="rp-find">
        <Search />
        <input
          placeholder="筛选论文"
          aria-label="筛选论文"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <div className="rp-choose-list">
        {items.map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              checked={selected.includes(p.id)}
              disabled={
                busy || (!selected.includes(p.id) && selected.length >= 100)
              }
              onChange={(e) =>
                set(
                  e.target.checked
                    ? [...selected, p.id]
                    : selected.filter((s) => s !== p.id),
                )
              }
            />
            <FileText />
            <span>{p.title}</span>
            <small>{p.pages} 页</small>
          </label>
        ))}
        {!library && !error && <p>正在读取论文库…</p>}
        {library && !items.length && (
          <p>
            {papers.length
              ? "没有匹配的论文"
              : "暂无可添加的论文。可在对话框中上传 PDF。"}
          </p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="rp-line">
        <small>已选 {selected.length} 篇</small>
        <button
          className="rp-primary"
          disabled={!selected.length || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await add(papers.filter((p) => selected.includes(p.id)));
              close();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          添加至对话
        </button>
      </div>
    </dialog>
  );
}
