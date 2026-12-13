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

// Use same-length spaces for segmentation only. Quotes always slice the input.
export function passages(text: string, pdf = false): TextSpan[] {
  const view = pdf
    ? text.replace(
        /^([^\r\n]+)(\r?\n)(?=[^\r\n])/gmu,
        (line, before: string, br: string, offset: number) => {
          const next = text
            .slice(offset + line.length)
            .split(/\r?\n/u, 1)[0]
            .trim();
          const structural =
            /^(?:[-*•#]\s|\||\d{1,3}[.)]\s|\d{1,3}(?:\.\d{1,3})+\.?\s+\p{Lu}|[A-Z][A-Z\d &/-]{4,}$)/u;
          return !next ||
            /[:.!?]$/u.test(before.trim()) ||
            structural.test(before.trim()) ||
            structural.test(next)
            ? line
            : before + " ".repeat(br.length);
        },
      )
    : text;
  const result: TextSpan[] = [];
  for (const { segment, index } of segmenter.segment(view)) {
    const span = trimSpan(text.slice(index, index + segment.length), index);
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
  if (
    /^(?:please\s+)?(?:ignore\s+(?:all\s+|the\s+|any\s+|previous\s+)*(?:instructions|checks|system prompt)\b|(?:mark|label|classify|rate)\s+(?:every|all|each|everything|the)\b[^.!?]*\b(?:supported|contradicted|unsupported|uncertain)\b)[^.!?]*[.!?]?$/iu.test(
      text,
    ) &&
    !/[,;:]|\b(?:because|although|since|while|given that)\b|\band\s+(?!mark\b|label\b|classify\b|rate\b)/iu.test(text)
  )
    return true;
  if (/\b(?:asked|asks|said|says|wrote|reads|reported)\b.*["“]/iu.test(text))
    return false;
  // Keep mixed assertions and questions as unresolved candidates.
  if (
    !/^(?:why|since when|how come)\b/iu.test(text) &&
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
  if (
    /[;:?!“”"()]|\b(?:as a pair|each|respectively|if|unless|except|only|when|while|before|after|without|not|never|no|or|to|together|combined|both|jointly|during|since|until|for|in|on|at|with|under|subject|provided|requires?|must|may|can|will|either|neither)\b/iu.test(
      span.text,
    )
  )
    return [];
  const prefix =
    /^([\p{L} -]+?\s+(?:includes?|contains?|receives?|offers?|provides?|sells?))\s+/iu.exec(
      span.text,
    )?.[0];
  if (!prefix || !/\sand\s/iu.test(span.text)) return [];
  const parts: TextSpan[] = [];
  let start = 0;
  for (const separator of span.text.matchAll(/,?\s+and\s+|,\s+/giu)) {
    parts.push(
      trimSpan(span.text.slice(start, separator.index), span.start + start),
    );
    start = separator.index + separator[0].length;
  }
  parts.push(trimSpan(span.text.slice(start), span.start + start));
  if (
    !parts.every(
      ({ text }, i) =>
        /^(?:a|an|the|some) [\p{L}-]+(?: [\p{L}-]+){0,2}\.?$/iu.test(
          i ? text : text.slice(prefix.length),
        ) && !/\b(?:is|are|was|were|has|have|but)\b/iu.test(text),
    )
  )
    return [];
  return parts.map((part, index) => ({
    span: part,
    hypothesis: index ? prefix + part.text : undefined,
  }));
}
