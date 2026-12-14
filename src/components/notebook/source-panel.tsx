import { Menu } from "@base-ui/react/menu";
import { ArrowUpRight, Ellipsis, Eye, Files } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { Upload } from "@/components/animate-ui/icons/upload";
import type { Evidence, SourceText, Verdict } from "@/engine";
import {
  DOCUMENT_LIMITS,
  type ImportProgress,
  type ReferenceDocument,
} from "@/lib/documents";

export type SourceAddress = Pick<SourceText, "sourceId" | "page"> & { citation?: true };

const SourceViewer = lazy(() =>
  import("./source-viewer").then(({ SourceViewer }) => ({
    default: SourceViewer,
  })),
);

function preloadPdfReader() {
  void import("@/lib/read-pdf").then(({ preloadPdfWorker }) => preloadPdfWorker()).catch(() => {});
}

function DocumentIcon({ format }: { format: "pdf" | "txt" | "md" }) {
  return (
    <svg
      className="document-type-icon"
      data-format={format}
      viewBox="0 0 26 30"
      aria-hidden="true"
    >
      <path
        className="document-icon-paper"
        d="M5 1.5h10l6.5 6.5v18a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5v-22A2.5 2.5 0 0 1 5 1.5Z"
      />
      <path
        className="document-icon-fold"
        d="M15 1.5v5A1.5 1.5 0 0 0 16.5 8h5"
      />
      {format === "md" ? (
        <path
          className="document-icon-fold"
          d="M6 21v-6l3 3 3-3v6m4-6v6m-2-2 2 2 2-2"
        />
      ) : (
        <text
          x="12"
          y="22"
          textAnchor="middle"
          fontSize="7"
          fontWeight="750"
          fill="currentColor"
        >
          {format.toUpperCase()}
        </text>
      )}
    </svg>
  );
}

export function SourcePanel({
  notes,
  length,
  limit,
  deep,
  documents,
  documentStatus,
  viewer,
  evidence,
  evidenceKind,
  evidenceNavigation,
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
  limit: number;
  deep: boolean;
  documents: ReferenceDocument[];
  documentStatus?: (id: string) => string;
  viewer: SourceAddress | null;
  evidence?: Evidence;
  evidenceKind?: "proof" | "context";
  evidenceNavigation?: { index: number; total: number; move: (step: number) => void };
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
  const [dragging, setDragging] = useState(false);
  const [expandedNotes, setExpandedNotes] = useState(false);
  const viewSource = documents.find(({ id }) => id === viewer?.sourceId);
  const evidenceDocument = documents.find(
    ({ id }) => id === evidence?.sourceId,
  );
  const sourceText =
    evidence?.sourceId === "notes"
      ? notes
      : evidenceDocument?.pages.find(({ number }) => number === evidence?.page)
          ?.text;
  const exact =
    evidence &&
    sourceText?.slice(evidence.start, evidence.end) === evidence.quote
      ? evidence
      : undefined;
  const showNotes = !documents.length || !!notes || expandedNotes;
  const accept = deep ? ".txt,.pdf,.md,.markdown" : ".txt,.pdf";

  return (
    <section
      className="notebook-page source-panel"
      aria-labelledby="reference-title"
    >
      <div className="panel-title">
        <Files className="editor-icon" aria-hidden="true" />
        <div>
          <h2 id="reference-title">Reference</h2>
          <p>
            {documents.length
              ? `${documents.length} / ${DOCUMENT_LIMITS.files} documents`
              : deep
                ? "Paste text or add PDF, TXT or Markdown."
                : "Paste text or add PDF or TXT files."}
          </p>
        </div>
        <button
          type="button"
          className="outline-button upload-button"
          disabled={busy}
          onClick={() => {
            if (deep) preloadPdfReader();
            input.current?.click();
          }}
        >
          <Upload size={16} animateOnHover animateOnTap aria-hidden="true" />{" "}
          Add files
        </button>
      </div>
      <div className="notebook-page-body">
        <input
          ref={input}
          aria-label="Upload reference files"
          type="file"
          accept={accept}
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
          accept={accept}
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (replacing.current) onFiles(files, replacing.current);
            replacing.current = null;
          }}
        />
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
            if (!(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            ))
              setDragging(false);
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.files.length) return;
            event.preventDefault();
            setDragging(false);
            if (!busy) onFiles(Array.from(event.dataTransfer.files));
          }}
        >
          {showNotes ? (
            <textarea
              aria-label="Reference document"
              className="text-sheet"
              readOnly={busy}
              value={notes}
              placeholder="Paste the policy, notes, or document you want to check against…"
              onChange={(event) => onNotes(event.target.value)}
              aria-describedby="reference-limit"
            />
          ) : (
            <button
              type="button"
              className="text-button add-notes"
              disabled={busy}
              onClick={() => setExpandedNotes(true)}
            >
              + Add text
            </button>
          )}
          {!!documents.length && (
            <ul className="document-list" aria-label="Attached sources">
              {documents.map((item) => {
                const markdown = /\.(?:md|markdown)$/iu.test(item.name);
                const format =
                  item.kind === "pdf"
                    ? `PDF · ${item.pages.length} ${item.pages.length === 1 ? "page" : "pages"}`
                    : markdown
                      ? "Markdown"
                      : "TXT";
                const size =
                  item.size === undefined
                    ? ""
                    : item.size >= 1024 ** 2
                      ? ` · ${(item.size / 1024 ** 2).toFixed(1)} MB`
                      : ` · ${Math.max(1, Math.round(item.size / 1024))} KB`;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="text-button doc-name"
                      title={`Preview ${item.name}`}
                      onClick={() =>
                        onView({
                          sourceId: item.id,
                          page: item.pages[0]?.number,
                        })
                      }
                    >
                      <DocumentIcon
                        format={
                          item.kind === "pdf" ? "pdf" : markdown ? "md" : "txt"
                        }
                      />
                      <span>
                        {item.name}
                        <small>
                          {format}
                          {size} ·{" "}
                          {documentStatus?.(item.id) ??
                            (deep ? "Text ready" : "Ready")}
                        </small>
                      </span>
                      <Eye
                        className="document-preview-icon"
                        size={16}
                        aria-hidden="true"
                      />
                    </button>
                    <Menu.Root>
                      <Menu.Trigger
                        className="icon-button"
                        aria-label={`Actions for ${item.name}`}
                      >
                        <Ellipsis size={18} />
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Positioner
                          sideOffset={4}
                          align="end"
                          className="example-positioner"
                        >
                          <Menu.Popup className="notebook-popover source-actions">
                            <Menu.Item
                              disabled={busy}
                              onClick={() => {
                                if (deep) preloadPdfReader();
                                replacing.current = item.id;
                                replacement.current?.click();
                              }}
                            >
                              Replace document
                            </Menu.Item>
                            {item.pdf && (
                              <Menu.Item
                                onClick={() => {
                                  void import("./source-viewer").then(
                                    ({ downloadPdf }) => downloadPdf(item),
                                  );
                                }}
                              >
                                Download original
                              </Menu.Item>
                            )}
                            <Menu.Item
                              disabled={busy}
                              onClick={() => onRemove(item.id)}
                            >
                              Remove document
                            </Menu.Item>
                          </Menu.Popup>
                        </Menu.Positioner>
                      </Menu.Portal>
                    </Menu.Root>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {exact && evidenceKind === "proof" && deep && (
          <div className="deep-reference-evidence">
            <span>Selected evidence</span>
            {evidenceDocument ? (
              <button
                type="button"
                className="text-button evidence-link"
                onClick={() =>
                  onView({ sourceId: exact.sourceId, page: exact.page, citation: true })
                }
              >
                {evidenceDocument.kind === "pdf" && exact.page !== undefined
                  ? `Open page ${exact.page}`
                  : "Open evidence"}
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            ) : (
              <a
                href="#evidence-inspector"
                className="text-button evidence-link"
              >
                Review excerpt <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
        {exact && evidenceKind === "proof" && !deep && (
          <div
            tabIndex={-1}
            className="source-text inline-evidence"
            data-source-preview
          >
            <span>
              Exact evidence
              {exact.page === undefined ? "" : ` · Page ${exact.page}`}
            </span>
            <blockquote>
              <mark
                key={flashToken}
                data-verdict={verdict}
                className={
                  flashEvidence?.passageId === exact.passageId
                    ? "evidence-flash"
                    : undefined
                }
              >
                {exact.quote}
              </mark>
            </blockquote>
          </div>
        )}
        <div className="editor-footer">
          <span
            id="reference-limit"
            className={length > limit ? "over-limit" : ""}
          >
            {length.toLocaleString("en-US")} / {limit.toLocaleString("en-US")}{" "}
            chars
          </span>
          {!documents.length && (
            <span>
              {deep ? "Drop PDF, TXT or Markdown here" : "Drop PDF or TXT here"}
            </span>
          )}
        </div>
        {progress && (
          <div className="upload-progress" role="status">
            <span className="activity-dot" aria-hidden="true" />
            <span>
              {progress.stage ?? "Reading"} {progress.name}
              {progress.page
                ? ` · page ${progress.page} of ${progress.pages}`
                : ""}
            </span>
            <button type="button" className="text-button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        )}
        {viewer && viewSource && (
          <Suspense fallback={<p role="status">Opening preview…</p>}>
            <SourceViewer
              key={`${viewer.sourceId}:${viewer.page ?? ""}`}
              source={viewSource}
              initialPage={viewer.page}
              evidence={viewer.citation ? exact : undefined}
              evidenceKind={viewer.citation ? evidenceKind : undefined}
              navigation={viewer.citation ? evidenceNavigation : undefined}
              verdict={verdict}
              deep={deep}
              onClose={() => onView(null)}
            />
          </Suspense>
        )}
      </div>
    </section>
  );
}
