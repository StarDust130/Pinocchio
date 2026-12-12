"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  Plus,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { Evidence, Verdict } from "@/engine";
import type { ReferenceDocument } from "@/lib/documents";
import { PdfPreview } from "./pdf-preview";

export function SourceViewer({
  source,
  initialPage,
  evidence,
  evidenceKind,
  deep,
  navigation,
  verdict,
  onClose,
}: {
  source: ReferenceDocument;
  initialPage?: number;
  evidence?: Evidence;
  evidenceKind?: "proof" | "context";
  deep?: boolean;
  verdict?: Verdict;
  navigation?: { index: number; total: number; move: (step: number) => void };
  onClose: () => void;
}) {
  const [page, setPage] = useState(initialPage ?? 1);
  const [pageEntry, setPageEntry] = useState<string>();
  const [position, setPosition] = useState({ page: initialPage ?? 1 });
  const [zoom, setZoom] = useState(100);
  const isPdf = source.kind === "pdf";
  const total = source.pages.length;
  const citation = useMemo(() => {
    if (evidenceKind !== "proof" || evidence?.sourceId !== source.id || evidence.page === undefined) return;
    const pageText = source.pages.find(({ number }) => number === evidence.page)?.text;
    if (pageText?.slice(evidence.start, evidence.end) === evidence.quote)
      return { evidence, pageText, verdict };
  }, [evidenceKind, evidence, source, verdict]);
  const exactEvidence =
    evidence?.sourceId === source.id &&
    evidence.page === (isPdf ? page : undefined) &&
    source.pages
      .find(({ number }) => number === evidence.page)
      ?.text.slice(evidence.start, evidence.end) === evidence.quote
      ? evidence
      : undefined;

  function go(to: number) {
    const target = Number.isSafeInteger(to)
      ? Math.min(total, Math.max(1, to))
      : page;
    setPage(target);
    setPageEntry(undefined);
    setPosition({ page: target });
  }

  function changeZoom(value: number) {
    setZoom(value);
    setPosition({ page });
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="semantic-backdrop" />
        <Dialog.Popup
          className={
            deep ? "document-viewer deep-document-viewer" : "document-viewer"
          }
        >
          <div className="document-viewer-heading">
            <Dialog.Title>{source.name}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close preview">
              <X size={18} />
            </Dialog.Close>
          </div>
          {navigation && evidenceKind === "proof" && exactEvidence && navigation.total > 1 && (
            <div className="pdf-controls evidence-navigation" aria-label="Evidence navigation">
              {navigation.index > 0 && <button type="button" className="icon-button" aria-label="Previous evidence" onClick={() => navigation.move(-1)}><ChevronLeft size={16} /></button>}
              <span data-verdict={verdict}>Evidence {navigation.index + 1} of {navigation.total} · {verdict}</span>
              {navigation.index + 1 < navigation.total && <button type="button" className="icon-button" aria-label="Next evidence" onClick={() => navigation.move(1)}><ChevronRight size={16} /></button>}
            </div>
          )}
          {isPdf ? (
            source.pdf ? (
              <>
                <div className="pdf-controls" aria-label="PDF controls">
                  <div className="pdf-navigation">
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => go(page - 1)}
                      disabled={page <= 1}
                      aria-label="Previous PDF page"
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        go(pageEntry?.trim() ? Number(pageEntry) : page);
                      }}
                    >
                      <label>
                        <span className="sr-only">PDF page number</span>
                        <input
                          value={pageEntry ?? String(page)}
                          inputMode="numeric"
                          onChange={(event) => setPageEntry(event.target.value)}
                          onBlur={() => setPageEntry(undefined)}
                        />
                      </label>
                      <span>of {total}</span>
                    </form>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => go(page + 1)}
                      disabled={page >= total}
                      aria-label="Next PDF page"
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                  <div className="pdf-navigation">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Zoom out"
                      onClick={() => changeZoom(zoom - 25)}
                      disabled={zoom <= 50}
                    >
                      <Minus size={16} />
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => changeZoom(100)}
                      aria-label="Fit to width"
                    >
                      Fit
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Zoom in"
                      onClick={() => changeZoom(zoom + 25)}
                      disabled={zoom >= 200}
                    >
                      <Plus size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Download original PDF"
                      onClick={() => downloadPdf(source)}
                    >
                      <Download size={16} />
                    </button>
                  </div>
                </div>
                <PdfPreview
                  file={source.pdf}
                  fingerprint={
                    typeof source.pdf === "string"
                      ? source.fingerprint
                      : undefined
                  }
                  position={position}
                  zoom={zoom}
                  citation={citation}
                  onPageChange={setPage}
                />
              </>
            ) : (
              <Dialog.Description>
                The original PDF is unavailable. Reattach the file to preview
                its pages.
              </Dialog.Description>
            )
          ) : (
            <div className="source-document-text">
              {deep && exactEvidence && evidenceKind === "proof" ? (
                <>
                  {source.pages[0]?.text.slice(0, exactEvidence.start)}
                  <mark>{exactEvidence.quote}</mark>
                  {source.pages[0]?.text.slice(exactEvidence.end)}
                </>
              ) : (
                source.pages[0]?.text
              )}
            </div>
          )}
          {exactEvidence && (!deep || isPdf || evidenceKind === "context") && (
            <div className="viewer-evidence">
              <strong>
                {evidenceKind === "context" ? "Inconclusive source context" : "Exact evidence"}
                {isPdf && ` · Page ${page}`}
              </strong>
              <blockquote>{exactEvidence.quote}</blockquote>
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function downloadPdf(source: ReferenceDocument) {
  if (!source.pdf) return;
  const temporary = typeof source.pdf !== "string";
  const url = temporary
    ? URL.createObjectURL(source.pdf as File)
    : (source.pdf as string);
  const link = document.createElement("a");
  link.href = url;
  link.download = source.name;
  link.click();
  if (temporary) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
