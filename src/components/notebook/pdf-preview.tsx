"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "pdfjs-dist/web/pdf_viewer.css";
import type { Evidence, Verdict } from "@/engine";
import type {
  PDFDocumentProxy,
  PDFDocumentLoadingTask,
  RenderTask,
} from "pdfjs-dist";

type Citation = { evidence: Evidence; pageText: string; verdict?: Verdict };

function PdfPage({ pdf, page, citation }: { pdf: PDFDocumentProxy; page: number; citation?: Citation }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayer = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  useEffect(() => {
    let disposed = false;
    let task: RenderTask | undefined;
    const sheet = canvas.current;
    if (!sheet) return;

    void pdf
      .getPage(page)
      .then(async (current) => {
        try {
          if (disposed) return;
          const size = current.getViewport({ scale: 1 });
          const viewport = current.getViewport({
            scale: Math.min(2.5, 1800 / size.width, 2400 / size.height),
          });
          sheet.width = Math.ceil(viewport.width);
          sheet.height = Math.ceil(viewport.height);
          task = current.render({ canvas: sheet, viewport });
          await task.promise;
          if (!disposed) setStatus("ready");
        } finally {
          current.cleanup();
        }
      })
      .catch(() => {
        if (!disposed) setStatus("error");
      });

    return () => {
      disposed = true;
      task?.cancel();
      sheet.width = 0;
      sheet.height = 0;
    };
  }, [pdf, page]);

  useEffect(() => {
    const container = textLayer.current;
    const sheet = canvas.current;
    if (!citation || status !== "ready" || !container || !sheet) return;
    let disposed = false;
    let layer: import("pdfjs-dist").TextLayer | undefined;
    let observer: ResizeObserver | undefined;
    const draw = async () => {
      const [{ TextLayer }, pdfPage] = await Promise.all([import("pdfjs-dist"), pdf.getPage(page)]);
      const content = await pdfPage.getTextContent({ disableNormalization: true });
      if (disposed) return;
      const items = content.items.filter((item) => "str" in item);
      const original = items.map((item) => item.str + (item.hasEOL ? "\n" : item.str ? " " : "")).join("").trimEnd();
      if (original !== citation.pageText || original.slice(citation.evidence.start, citation.evidence.end) !== citation.evidence.quote) return;
      const viewport = pdfPage.getViewport({ scale: 1 });
      const resize = () => container.style.setProperty("--total-scale-factor", String(sheet.clientWidth / viewport.width));
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(sheet);
      layer = new TextLayer({ textContentSource: content, container, viewport });
      await layer.render();
      if (disposed) return;
      const spans = layer.textDivs;
      if (spans.length !== items.length || items.some((item, i) => spans[i].textContent !== item.str)) return;
      let offset = 0;
      const ranges: Range[] = [];
      items.forEach((item, i) => {
        const start = Math.max(0, citation.evidence.start - offset);
        const end = Math.min(item.str.length, citation.evidence.end - offset);
        const node = spans[i].firstChild;
        if (end > start && node?.nodeType === Node.TEXT_NODE) {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          ranges.push(range);
        }
        offset += item.str.length + (item.hasEOL || item.str ? 1 : 0);
      });
      if (!ranges.length || !CSS.highlights) return;
      CSS.highlights.set("notebook-pdf-evidence", new Highlight(...ranges));
      const box = ranges[0].getBoundingClientRect();
      const scroller = container.closest(".pdf-continuous");
      if (scroller && box.height) scroller.scrollTop += box.top - scroller.getBoundingClientRect().top - 48;
    };
    void draw().catch(() => {});
    return () => {
      disposed = true;
      layer?.cancel();
      observer?.disconnect();
      container.replaceChildren();
      CSS.highlights?.delete("notebook-pdf-evidence");
    };
  }, [citation, page, pdf, status]);

  return (
    <>
      {status === "error" && (
        <p role="alert">Page {page} could not be rendered.</p>
      )}
      <canvas
        ref={canvas}
        hidden={status !== "ready"}
        aria-label={`Original PDF page ${page}`}
      />
      {citation && <div ref={textLayer} className="textLayer notebook-pdf-text" data-verdict={citation.verdict} aria-hidden="true" />}
    </>
  );
}

type PagePosition = { page: number };
type ReaderProps = {
  position: PagePosition;
  zoom: number;
  onPageChange: (page: number) => void;
  citation?: Citation;
};

function PdfPages({
  pdf,
  aspect,
  position,
  zoom,
  onPageChange,
  citation,
}: ReaderProps & {
  pdf: PDFDocumentProxy;
  aspect: number;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState<Set<number>>(
    () => new Set([position.page]),
  );

  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const visible = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.pdfPage);
          if (entry.isIntersecting) visible.add(page);
          else visible.delete(page);
        }
        setNearby(new Set(visible));
      },
      { root: viewport, rootMargin: "240px 0px" },
    );
    for (const page of viewport.children) observer.observe(page);
    return () => observer.disconnect();
  }, [pdf]);

  useLayoutEffect(() => {
    const viewport = scroll.current;
    const target = viewport?.children[position.page - 1] as
      HTMLElement | undefined;
    if (target && viewport) viewport.scrollTop = target.offsetTop;
  }, [position, zoom]);

  function syncPage(viewport: HTMLDivElement) {
    if (
      viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2 &&
      viewport.scrollHeight > viewport.clientHeight
    ) {
      onPageChange(pdf.numPages);
      return;
    }
    const y = viewport.scrollTop + Math.min(120, viewport.clientHeight / 4);
    let low = 0;
    let high = pdf.numPages - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((viewport.children[middle] as HTMLElement).offsetTop <= y)
        low = middle;
      else high = middle - 1;
    }
    onPageChange(low + 1);
  }

  return (
    <div
      className="pdf-preview pdf-continuous"
      ref={scroll}
      tabIndex={0}
      role="region"
      aria-label="PDF pages"
      onScroll={(event) => syncPage(event.currentTarget)}
    >
      {Array.from({ length: pdf.numPages }, (_, i) => {
        const page = i + 1;
        return (
          <div
            className="pdf-page-slot"
            key={page}
            data-pdf-page={page}
            style={{ width: `${zoom}%`, aspectRatio: aspect }}
          >
            {nearby.has(page) && <PdfPage pdf={pdf} page={page} citation={citation?.evidence.page === page ? citation : undefined} />}
          </div>
        );
      })}
    </div>
  );
}

export function PdfPreview({
  file,
  fingerprint,
  ...reader
}: ReaderProps & { file: File | string; fingerprint?: string }) {
  const [document, setDocument] = useState<{
    pdf: PDFDocumentProxy;
    aspect: number;
  }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false;
    let task: PDFDocumentLoadingTask | undefined;
    const controller = new AbortController();
    async function load() {
      try {
        const [{ getDocument }, { configurePdfWorker }] = await Promise.all([
          import("pdfjs-dist"),
          import("../../lib/read-pdf"),
        ]);
        let data;
        if (typeof file !== "string") {
          data = { data: new Uint8Array(await file.arrayBuffer()) };
        } else if (fingerprint) {
          const response = await fetch(file, { signal: controller.signal });
          if (!response.ok) throw new Error("Could not load the PDF.");
          const bytes = await response.arrayBuffer();
          const hash = new Uint8Array(
            await crypto.subtle.digest("SHA-256", bytes),
          );
          const actual = Array.from(hash, (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join("");
          if (actual !== fingerprint)
            throw new Error(
              "PDF fingerprint does not match the prepared index.",
            );
          data = { data: new Uint8Array(bytes) };
        } else {
          data = { url: file };
        }
        if (disposed) return;
        configurePdfWorker();
        task = getDocument({
          ...data,
          stopAtErrors: true,
          disableAutoFetch: true,
          disableStream: true,
        });
        const pdf = await task.promise;
        const first = await pdf.getPage(1);
        const { width, height } = first.getViewport({ scale: 1 });
        first.cleanup();
        if (!disposed) setDocument({ pdf, aspect: width / height });
      } catch {
        if (!disposed) setError(true);
      }
    }
    void load();
    return () => {
      disposed = true;
      controller.abort();
      void task?.destroy().catch(() => {});
    };
  }, [file, fingerprint]);

  if (error)
    return (
      <div className="pdf-preview">
        <p role="alert">
          The original PDF could not be opened. Exact cited text remains
          available.
        </p>
      </div>
    );
  if (!document)
    return (
      <div className="pdf-preview">
        <p role="status">Opening PDF…</p>
      </div>
    );
  return <PdfPages {...document} {...reader} />;
}
