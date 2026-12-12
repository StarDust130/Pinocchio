import type { Span } from "./types.ts";

export interface TextSpan extends Span {
  text: string;
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const listMarker = /^(?:[-*•]\s+|\d{1,3}[.)](?:\s+|$))/u;
const compound = /[;]|\b(?:and|or|but|nor|yet|whereas|while)\b/iu;
const independentBoundary = /;\s*|,?\s+and\s+/giu;

function trimSpan(text: string, offset: number): TextSpan {
  const leading = text.trimStart();
  const trimmed = leading.trimEnd();
  const start = offset + text.length - leading.length;
  return { text: trimmed, start, end: start + trimmed.length };
}

export function passages(text: string): TextSpan[] {
  const result: TextSpan[] = [];
  for (const { segment, index } of segmenter.segment(text)) {
    const span = trimSpan(segment, index);
    const marker = span.text.match(listMarker)?.[0];
    if (marker) {
      const lineStart =
        span.start === 0 ? 0 : text.lastIndexOf("\n", span.start - 1) + 1;
      if (!text.slice(lineStart, span.start).trim()) {
        if (marker !== span.text) {
          result.push(
            trimSpan(
              span.text.slice(marker.length),
              span.start + marker.length,
            ),
          );
          continue;
        }
        const restOfLine = /[ \t]+\S/uy;
        restOfLine.lastIndex = span.end;
        if (restOfLine.test(text)) continue;
      }
    }
    if (span.text) result.push(span);
  }
  return result;
}

export function statement(text: string): string {
  return text.replace(/(?<!\.)\.$/u, "");
}

export function isNonFactual(text: string): boolean {
  // Keep mixed assertions and questions as unresolved candidates.
  if (
    /\?["”']?$/u.test(text) &&
    !/[,;:]|\b(?:and|but|because|since|although)\b/iu.test(text)
  ) {
    return true;
  }
  return (
    /^(?:hello|hi|hey|thanks|thank you|you're welcome|goodbye|good morning|good afternoon|good evening|have a nice day)[.!…]*$/iu.test(
      text,
    ) || /^[\p{P}\p{S}\s]+$/u.test(text)
  );
}

export function isCompound(text: string): boolean {
  return compound.test(text);
}

export function clauses(span: TextSpan): TextSpan[] {
  const pieces: TextSpan[] = [];
  let start = 0;
  for (const match of span.text.matchAll(independentBoundary)) {
    pieces.push(
      trimSpan(span.text.slice(start, match.index), span.start + start),
    );
    start = match.index + match[0].length;
  }
  pieces.push(trimSpan(span.text.slice(start), span.start + start));
  return pieces;
}
