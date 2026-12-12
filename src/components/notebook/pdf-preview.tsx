"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  PDFDocumentProxy,
  PDFDocumentLoadingTask,
  RenderTask,
} from "pdfjs-dist";

function PdfPage({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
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
    </>
  );
}

type PagePosition = { page: number };
type ReaderProps = {
  position: PagePosition;
  zoom: number;
  onPageChange: (page: number) => void;
};

function PdfPages({
  pdf,
  aspect,
  position,
  zoom,
  onPageChange,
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
            {nearby.has(page) && <PdfPage pdf={pdf} page={page} />}
          </div>
        );
      })}
    </div>
  );
}

export function PdfPreview({
  file,
  ...reader
}: ReaderProps & { file: File | string }) {
  const [document, setDocument] = useState<{
    pdf: PDFDocumentProxy;
    aspect: number;
  }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      try {
        const [{ getDocument }, { configurePdfWorker }] = await Promise.all([
          import("pdfjs-dist"),
          import("../../lib/read-pdf"),
        ]);
        const data =
          typeof file === "string"
            ? { url: file }
            : { data: new Uint8Array(await file.arrayBuffer()) };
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
      void task?.destroy().catch(() => {});
    };
  }, [file]);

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
