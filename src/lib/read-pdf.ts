import { getDocument, GlobalWorkerOptions, OPS, type PDFDocumentLoadingTask } from "pdfjs-dist";

export function configurePdfWorker() {
  GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
}

export function preloadPdfWorker() {
  configurePdfWorker();
  const href = GlobalWorkerOptions.workerSrc;
  if (document.head.querySelector(`link[rel="modulepreload"][href="${href}"]`)) return;
  const preload = document.createElement("link");
  preload.rel = "modulepreload";
  preload.href = href;
  document.head.append(preload);
}

type PdfLimits = { referenceLimit: number; pageLimit: number; filePageLimit: number; allowMissingPages?: boolean; inspectImages?: boolean };

export function readPdf(
  bytes: ArrayBuffer,
  characterLimit: number,
  pageLimit: number,
  signal: AbortSignal,
  progress: (page: number, pages: number) => void,
  limits: PdfLimits = { referenceLimit: 50_000, pageLimit: 50, filePageLimit: 50 },
) {
  configurePdfWorker();
  return extractPdfPages(getDocument({
    data: new Uint8Array(bytes),
    stopAtErrors: true,
    disableFontFace: true,
  }), characterLimit, pageLimit, signal, progress, limits);
}

export async function extractPdfPages(
  task: PDFDocumentLoadingTask,
  characterLimit: number,
  pageLimit: number,
  signal: AbortSignal,
  progress: (page: number, pages: number) => void,
  limits: PdfLimits = { referenceLimit: 50_000, pageLimit: 50, filePageLimit: 50 },
) {
  let cleanup: Promise<void> | undefined;
  const destroy = () => (cleanup ??= task.destroy().catch(() => {}));
  const abort = () => {
    void destroy();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const pdf = await task.promise;
    if (pdf.numPages > pageLimit)
      throw new Error(`Combined PDFs exceed the ${limits.pageLimit}-page limit.`);
    if (pdf.numPages > limits.filePageLimit)
      throw new Error(`Page count exceeds the ${limits.filePageLimit}-page limit per PDF.`);
    const pages: { number: number; text: string; extraction?: "image" }[] = [];
    const imageOperators = new Set<number>([
      OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup,
      OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat,
    ]);
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted();
      progress(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const reader = page
        .streamTextContent({ disableNormalization: true })
        .getReader();
      const parts: string[] = [];
      let hasImages = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (!("str" in item) || (!item.str && !item.hasEOL)) continue;
            const text = item.str + (item.hasEOL ? "\n" : item.str ? " " : "");
            characterLimit -= text.length;
            if (characterLimit < 0)
              throw new Error(
                `Combined source text exceeds ${limits.referenceLimit.toLocaleString("en-US")} characters. Remove or shorten a source.`,
              );
            parts.push(text);
          }
        }
        if (limits.inspectImages) {
          signal.throwIfAborted();
          const { fnArray } = await page.getOperatorList();
          hasImages = fnArray.some((operator) => imageOperators.has(operator));
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        page.cleanup();
      }
      const text = parts.join("").trimEnd();
      if (!text.trim() && !limits.allowMissingPages) {
        throw new Error(
          `Page ${number} has no extractable text. Try a text-based PDF with text on every page. OCR is unavailable.`,
        );
      }
      pages.push({ number, text, ...(hasImages ? { extraction: "image" as const } : {}) });
    }
    if (!pages.some(({ text }) => text.trim())) {
      throw new Error("This PDF has no extractable text. OCR is unavailable.");
    }
    return pages;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.name === "PasswordException") {
      throw new Error(
        "This PDF is password protected. Upload an unlocked copy.",
      );
    }
    if (
      error instanceof Error &&
      /^(Combined |Page count |Page \d+ has no|This PDF has no)/u.test(error.message)
    )
      throw error;
    throw new Error("This PDF could not be read. Try a valid text-based PDF.");
  } finally {
    signal.removeEventListener("abort", abort);
    await destroy();
  }
}
