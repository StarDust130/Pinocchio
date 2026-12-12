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
  if (/^(?:please\s+)?(?:ignore\s+(?:all\s+|the\s+|any\s+|previous\s+)*(?:instructions|checks|system prompt)\b|(?:mark|label|classify|rate)\s+(?:every|all|each|everything|the)\b[^.!?]*\b(?:supported|contradicted|unsupported|uncertain)\b)[^.!?]*[.!?]?$/iu.test(text) &&
      !/[,;:]|\band\s+(?!mark\b|label\b|classify\b|rate\b)/iu.test(text)) return true;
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

export function sharedObjectClaims(span: TextSpan) {
  if (/[,;:?!“”"()]|\b(?:if|unless|except|only|when|while|before|after|without|not|never|no|or|to|together|combined|both|jointly|during|since|until|for|in|on|at)\b/iu.test(span.text)) return [];
  const parts = clauses(span);
  if (parts.length < 2) return [];
  const prefix = /^([\p{L} -]+?\s+(?:includes?|contains?|receives?|offers?|provides?|sells?))\s+(?:a|an|the|some)\s+\p{L}/iu.exec(parts[0].text)?.[1];
  if (!prefix || !parts.slice(1).every(({ text }) =>
    /^(?:a|an|the|some)\s+\p{L}/iu.test(text) &&
    !/\b(?:is|are|was|were|has|have|can|may|must|will|but)\b/iu.test(text)
  )) return [];
  return parts.map((part, index) => ({
    span: part,
    hypothesis: index ? `${prefix} ${part.text}` : undefined,
  }));
}
