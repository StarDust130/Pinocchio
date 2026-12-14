import { INPUT_LIMITS, type SourceText } from "../engine/index.ts";
import { DEEP_LIMITS } from "../deep/contracts.ts";

export const DOCUMENT_LIMITS = { files: 5, bytes: 10 * 1024 ** 2, pages: 50 };

export interface ReferenceDocument {
  id: string;
  name: string;
  kind: "text" | "pdf";
  pages: { number?: number; text: string; extraction?: SourceText["extraction"] }[];
  fingerprint?: string;
  inspectedImages?: boolean;
  pdf?: File | string;
  size?: number;
}

export type ImportProgress = {
  name: string;
  page?: number;
  pages?: number;
  stage?: string;
};

export function referenceSources(
  text: string,
  documents: ReferenceDocument[],
): SourceText[] {
  const sources: SourceText[] = text.trim()
    ? [{ sourceId: "notes", text }]
    : [];
  for (const document of documents) {
    for (const page of document.pages) {
      sources.push({
        sourceId: document.id,
        page: page.number,
        text: page.text,
        ...(page.extraction ? { extraction: page.extraction } : {}),
      });
    }
  }
  return sources;
}

export function textLength(sources: SourceText[]): number {
  return sources.reduce((length, source) => length + source.text.length, 0);
}

export async function importDocuments(
  files: readonly File[],
  existing: ReferenceDocument[],
  notes: string,
  signal: AbortSignal,
  progress: (value: ImportProgress) => void,
  deep = false,
  reusable: readonly ReferenceDocument[] = [],
): Promise<ReferenceDocument[]> {
  if (files.length + existing.length > DOCUMENT_LIMITS.files) {
    throw new Error(`Add up to ${DOCUMENT_LIMITS.files} source files.`);
  }
  const referenceLimit = deep ? DEEP_LIMITS.characters : INPUT_LIMITS.reference;
  const pageLimit = deep ? DEEP_LIMITS.combinedPages : DOCUMENT_LIMITS.pages;
  let remaining =
    referenceLimit - textLength(referenceSources(notes, existing));
  let remainingPages =
    pageLimit -
    existing.reduce(
      (count, document) =>
        count + (document.kind === "pdf" ? document.pages.length : 0),
      0,
    );
  const documents: ReferenceDocument[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    if (file.size === 0) throw new Error(`${file.name} is empty.`);
    if (file.size > DOCUMENT_LIMITS.bytes)
      throw new Error(`${file.name} exceeds 10 MB.`);
    const kind =
      /\.txt$/iu.test(file.name) ||
      (deep && /\.(?:md|markdown)$/iu.test(file.name))
        ? "text"
        : file.name.toLowerCase().endsWith(".pdf")
          ? "pdf"
          : undefined;
    if (!kind)
      throw new Error(
        `${file.name} must be a ${deep ? "TXT, Markdown or PDF" : "TXT or PDF"} file.`,
      );

    progress({ name: file.name, ...(deep && kind === "pdf" ? { stage: "Extracting" } : {}) });
    const bytes = await file.arrayBuffer();
    signal.throwIfAborted();
    if (
      deep &&
      kind === "text" &&
      bytes.byteLength > DEEP_LIMITS.characters * 4
    )
      throw new Error(`${file.name} exceeds Deep’s extracted text limit.`);
    const fingerprint = globalThis.crypto.subtle
      ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("")
      : undefined;
    signal.throwIfAborted();
    if (
      deep &&
      fingerprint &&
      [...existing, ...documents].some(
        (item) => item.fingerprint === fingerprint,
      )
    )
      throw new Error(`${file.name} is already in the notebook.`);
    const shared = fingerprint
      ? reusable.find(
          (item) =>
            item.fingerprint === fingerprint &&
            item.kind === kind &&
            item.size === file.size &&
            (kind !== "pdf" || (deep ? item.inspectedImages : item.pages.every(({ text }) => text.trim()))),
        )
      : undefined;
    let pages: ReferenceDocument["pages"];
    if (shared) {
      pages = shared.pages;
      if (kind === "pdf" && pages.length > remainingPages)
        throw new Error(`Combined PDFs exceed the ${pageLimit}-page limit.`);
      if (kind === "pdf" && deep && pages.length > DEEP_LIMITS.pdfPages)
        throw new Error(
          `Page count exceeds the ${DEEP_LIMITS.pdfPages}-page limit per PDF.`,
        );
    } else if (kind === "pdf") {
      if (deep) progress({ name: file.name, stage: "Loading PDF reader" });
      const { readPdf } = await import("./read-pdf");
      signal.throwIfAborted();
      pages = await readPdf(
        bytes,
        remaining,
        remainingPages,
        signal,
        (page, pages) => progress({ name: file.name, page, pages, ...(deep ? { stage: "Extracting" } : {}) }),
        deep
          ? { referenceLimit, pageLimit, filePageLimit: DEEP_LIMITS.pdfPages, allowMissingPages: true, inspectImages: true }
          : undefined,
      );
    } else {
      let text: string;
      try {
        text = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
      } catch {
        throw new Error(`${file.name} must be valid UTF-8 text.`);
      }
      if (!text.trim()) throw new Error(`${file.name} contains no text.`);
      pages = [{ text }];
    }
    signal.throwIfAborted();
    if (deep && kind === "pdf") {
      pages = pages.map((page) => page.text.replace(/\s/gu, "").length < 60
        ? { ...page, extraction: "sparse" as const } : page);
    }
    if (kind === "pdf") remainingPages -= pages.length;
    remaining -= pages.reduce((length, page) => length + page.text.length, 0);
    if (remaining < 0)
      throw new Error(
        `Combined source text exceeds ${referenceLimit.toLocaleString("en-US")} characters. Remove or shorten a source.`,
      );
    if (
      deep &&
      [...existing, ...documents].some(
        (item) =>
          item.kind === kind &&
          item.pages.length === pages.length &&
          item.pages.every((page, index) => page.text === pages[index].text),
      )
    )
      throw new Error(
        `${file.name} duplicates a source already in the notebook.`,
      );
    documents.push({
      id: globalThis.crypto.randomUUID(),
      name: file.name,
      kind,
      pages,
      fingerprint,
      ...(deep && kind === "pdf" ? { inspectedImages: true } : {}),
      size: file.size,
      pdf: kind === "pdf" ? (shared?.pdf ?? file) : undefined,
    });
  }
  return documents;
}
