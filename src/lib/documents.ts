import { INPUT_LIMITS, type SourceText } from "../engine/index.ts";

export const DOCUMENT_LIMITS = { files: 5, bytes: 10 * 1024 ** 2, pages: 50 };

export interface ReferenceDocument {
  id: string;
  name: string;
  kind: "text" | "pdf";
  pages: { number?: number; text: string }[];
}

export type ImportProgress = { name: string; page?: number; pages?: number };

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
): Promise<ReferenceDocument[]> {
  if (files.length + existing.length > DOCUMENT_LIMITS.files) {
    throw new Error(`Add up to ${DOCUMENT_LIMITS.files} source files.`);
  }
  let remaining =
    INPUT_LIMITS.reference - textLength(referenceSources(notes, existing));
  let remainingPages =
    DOCUMENT_LIMITS.pages -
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
    const kind = file.name.toLowerCase().endsWith(".txt")
      ? "text"
      : file.name.toLowerCase().endsWith(".pdf")
        ? "pdf"
        : undefined;
    if (!kind) throw new Error(`${file.name} must be a TXT or PDF file.`);

    progress({ name: file.name });
    const bytes = await file.arrayBuffer();
    signal.throwIfAborted();
    let pages: ReferenceDocument["pages"];
    if (kind === "pdf") {
      const { readPdf } = await import("./read-pdf");
      signal.throwIfAborted();
      pages = await readPdf(
        bytes,
        remaining,
        remainingPages,
        signal,
        (page, pages) => progress({ name: file.name, page, pages }),
      );
      remainingPages -= pages.length;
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
    remaining -= pages.reduce((length, page) => length + page.text.length, 0);
    if (remaining < 0)
      throw new Error(
        "Combined source text exceeds 50,000 characters. Remove or shorten a source.",
      );
    documents.push({
      id: globalThis.crypto.randomUUID(),
      name: file.name,
      kind,
      pages,
    });
  }
  return documents;
}
