import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { Upload } from "@/components/animate-ui/icons/upload";
import type { Evidence, SourceText, Verdict } from "@/engine";
import type { ImportProgress, ReferenceDocument } from "@/lib/documents";

export type SourceAddress = Pick<SourceText, "sourceId" | "page">;

export function SourcePanel({
  notes,
  length,
  documents,
  view,
  evidence,
  flashEvidence,
  flashToken,
  verdict,
  busy,
  progress,
  onNotes,
  onView,
  onRemove,
  onFiles,
  onCancel,
}: {
  notes: string;
  length: number;
  documents: ReferenceDocument[];
  view: SourceAddress | null;
  evidence?: Evidence;
  flashEvidence?: Evidence;
  flashToken: number;
  verdict?: Verdict;
  busy: boolean;
  progress: ImportProgress | null;
  onNotes: (value: string) => void;
  onView: (view: SourceAddress | null) => void;
  onRemove: (id: string) => void;
  onFiles: (files: File[], replacing?: string) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const replacement = useRef<HTMLInputElement>(null);
  const replacing = useRef<string>(null);
  const highlight = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);
  const document = documents.find(({ id }) => id === view?.sourceId);
  const text =
    view?.sourceId === "notes"
      ? notes
      : (document?.pages.find(({ number }) => number === view?.page)?.text ??
        "");
  const selected =
    evidence?.sourceId === view?.sourceId &&
    evidence?.page === view?.page &&
    evidence &&
    text.slice(evidence.start, evidence.end) === evidence.quote
      ? evidence
      : undefined;
  const shouldFlash =
    !!selected && flashEvidence?.passageId === selected.passageId;

  useEffect(() => {
    if (highlight.current) {
      const mark = highlight.current;
      const sheet = mark.closest<HTMLElement>(".source-text");
      if (sheet) {
        const top = Math.max(
          0,
          mark.offsetTop - sheet.clientHeight / 2 + mark.offsetHeight / 2,
        );
        sheet.scrollTo({ top, behavior: "smooth" });
      }
    }
  }, [selected, flashToken]);

  return (
    <section
      className="notebook-page source-panel"
      aria-labelledby="reference-title"
    >
      <div className="panel-title">
        <div>
          <h2 id="reference-title">Reference</h2>
          <p>Paste source text or add TXT and PDF files.</p>
        </div>
        <button
          type="button"
          className="outline-button upload-button"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} animateOnHover animateOnTap aria-hidden="true" />{" "}
          Add files
        </button>
      </div>
      <input
        ref={input}
        aria-label="Upload reference files"
        type="file"
        accept=".txt,.pdf"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          onFiles(files);
        }}
      />
      <input
        ref={replacement}
        aria-label="Replace reference file"
        type="file"
        accept=".txt,.pdf"
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (replacing.current) onFiles(files, replacing.current);
        }}
      />
      <div className="reference-tools">
        <button
          type="button"
          className="text-button notebook-tab"
          aria-pressed={!view}
          onClick={() => onView(null)}
        >
          Edit
        </button>
        <button
          type="button"
          className="text-button notebook-tab"
          aria-pressed={!!view}
          onClick={() => onView(view ?? { sourceId: "notes" })}
        >
          Preview
        </button>
      </div>
      <div
        className="source-drop"
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = busy ? "none" : "copy";
          if (!busy) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          setDragging(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setDragging(false);
          if (!busy) onFiles(Array.from(event.dataTransfer.files));
        }}
      >
        {view ? (
          <div className="source-preview">
            <div className="preview-label">
              <span>{document?.name ?? "Pasted reference"}</span>
              {view.page !== undefined && (
                <>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Previous PDF page"
                    disabled={view.page <= 1}
                    onClick={() =>
                      onView({ ...view, page: (view.page ?? 1) - 1 })
                    }
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span>
                    Page {view.page} of {document?.pages.length}
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Next PDF page"
                    disabled={view.page >= (document?.pages.length ?? 0)}
                    onClick={() =>
                      onView({ ...view, page: (view.page ?? 1) + 1 })
                    }
                  >
                    <ChevronRight size={15} />
                  </button>
                </>
              )}
            </div>
            {(view.page !== undefined || (selected && verdict)) && (
              <p className="pdf-caption">
                {view.page !== undefined && <span>Extracted PDF text</span>}
                {view.page !== undefined && selected && verdict && " · "}
                {selected && verdict && (
                  <span>
                    {verdict === "supported"
                      ? "Supporting evidence"
                      : verdict === "contradicted"
                        ? "Contradicting evidence"
                        : "Source context"}
                  </span>
                )}
              </p>
            )}
            <div
              className="text-sheet source-text"
              tabIndex={0}
              aria-label="Source text preview"
              data-source-preview
            >
              {selected ? (
                <>
                  {text.slice(0, selected.start)}
                  <mark
                    key={`${selected.passageId}-${flashToken}`}
                    ref={highlight}
                    className={shouldFlash ? "evidence-flash" : undefined}
                    data-verdict={verdict}
                  >
                    {text.slice(selected.start, selected.end)}
                  </mark>
                  {text.slice(selected.end)}
                </>
              ) : (
                text || "Add or paste reference text to preview it here."
              )}
            </div>
          </div>
        ) : (
          <textarea
            aria-label="Reference document"
            className="text-sheet"
            readOnly={busy}
            value={notes}
            placeholder="Paste the policy, notes, or document you want to check against…"
            onChange={(event) => onNotes(event.target.value)}
            aria-describedby="reference-limit"
          />
        )}
      </div>
      <div className="editor-footer">
        <span
          id="reference-limit"
          className={length > 50_000 ? "over-limit" : ""}
        >
          {length.toLocaleString("en-US")} / 50,000 chars
        </span>
        <span>Drop TXT or PDF here</span>
      </div>
      {progress && (
        <div className="upload-progress" role="status">
          <span className="activity-dot" aria-hidden="true" />
          <span>
            Reading {progress.name}
            {progress.page
              ? ` · page ${progress.page} of ${progress.pages}`
              : ""}
          </span>
          <button type="button" className="text-button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
      {documents.length > 0 && (
        <ul className="document-list" aria-label="Attached sources">
          {documents.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="text-button doc-name"
                onClick={() =>
                  onView({ sourceId: item.id, page: item.pages[0]?.number })
                }
              >
                <FileText size={16} aria-hidden="true" />
                <span>
                  {item.name}
                  <small>
                    {item.kind === "pdf" ? `${item.pages.length} pages` : "TXT"}{" "}
                    · Ready
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                aria-label={`Replace ${item.name}`}
                onClick={() => {
                  replacing.current = item.id;
                  replacement.current?.click();
                }}
              >
                Replace
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                aria-label={`Remove ${item.name}`}
                onClick={() => onRemove(item.id)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
