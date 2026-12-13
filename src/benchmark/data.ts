import {
  categories,
  families,
  type Category,
} from "../../datasets/benchmark-cases.ts";
import type { Evidence, SourceText, Span, Verdict } from "../engine/types.ts";

export const verdicts: Verdict[] = [
  "supported",
  "contradicted",
  "unsupported",
  "uncertain",
];
export const suites = ["development", "validation", "held-out"] as const;
export const datasetVersion = "wooden-notebook-v1";
export type Suite = (typeof suites)[number];
export type GoldClaim = Span & {
  id: string;
  text: string;
  standalone: string;
  verdict: Verdict;
  evidence: Evidence[];
  explanation: string;
  review: "suggested" | "pending";
  proofSets?: Evidence[][];
};
export type BenchmarkCase = {
  id: string;
  title: string;
  description: string;
  domain: string;
  suite: Suite;
  difficulty: "standard" | "challenging";
  categories: Category[];
  sources: SourceText[];
  answer: string;
  claims: GoldClaim[];
};

const development = new Set([
  "parcel",
  "astronomy",
  "gantry",
  "archive",
  "pantry",
  "export",
]);
const validation = new Set([
  "membership",
  "workshop",
  "vent",
  "grant",
  "garden",
  "cache",
]);

export const cases: BenchmarkCase[] = families.flatMap(({ domain, cases }) =>
  cases.map(([id, title, tags, sentences, labels, originalAnswer]) => {
    const answer = originalAnswer ?? labels.map(([text]) => text).join(" ");
    const sources: SourceText[] = [];
    const spans = sentences.map((quote, index): Evidence => {
      if (!index || (index === 1 && ["invoice", "replica"].includes(id)))
        sources.push({ sourceId: `${id}-doc-${sources.length + 1}`, text: "" });
      const source = sources[sources.length - 1];
      if (source.text) source.text += " ";
      const start = source.text.length;
      source.text += quote;
      return {
        sourceId: source.sourceId,
        passageId: `${source.sourceId}:${start}`,
        start,
        end: source.text.length,
        quote,
      };
    });
    let cursor = 0;
    return {
      id,
      title,
      description: `Check an answer against the ${title.toLowerCase()} reference.`,
      domain,
      suite: development.has(id)
        ? "development"
        : validation.has(id)
          ? "validation"
          : "held-out",
      difficulty: tags.some((tag) =>
        ["ambiguity", "scope", "context", "adversarial", "compound"].includes(
          tag,
        ),
      )
        ? "challenging"
        : "standard",
      categories: tags,
      sources,
      answer,
      claims: labels.map(
        ([text, verdict, evidence, explanation, standalone], index) => {
          const start = answer.indexOf(text, cursor);
          if (start < 0)
            throw new Error(`Missing answer slice: ${id}/${index + 1}`);
          cursor = start + text.length;
          return {
            id: `${id}-${index + 1}`,
            text,
            start,
            end: cursor,
            verdict,
            standalone: standalone ?? text,
            evidence: evidence.map((item) => spans[item]),
            explanation,
            review: verdict === "uncertain" ? "suggested" : "pending",
          };
        },
      ),
    };
  }),
);

export function validSlice(text: string, span: Span, quote: string) {
  return (
    Number.isSafeInteger(span.start) &&
    Number.isSafeInteger(span.end) &&
    span.start >= 0 &&
    span.end > span.start &&
    span.end <= text.length &&
    text.slice(span.start, span.end) === quote &&
    !!quote.trim()
  );
}

export function validEvidence(sources: readonly SourceText[], item: Evidence) {
  const source =
    item &&
    sources.find(
      ({ sourceId, page }) => item.sourceId === sourceId && item.page === page,
    );
  return !!source && validSlice(source.text, item, item.quote);
}

export function validateCases(items: readonly BenchmarkCase[]) {
  const ids = new Set<string>();
  const documents = new Map<string, Suite>();
  for (const item of items) {
    const unique = (id: string) => {
      if (typeof id !== "string" || !id.trim() || ids.has(id))
        throw new Error(`Invalid or duplicate ID: ${id}`);
      ids.add(id);
    };
    unique(item.id);
    if (
      !suites.includes(item.suite) ||
      !item.title?.trim() ||
      !item.description?.trim() ||
      !item.domain?.trim() ||
      !["standard", "challenging"].includes(item.difficulty) ||
      !item.categories.length ||
      item.categories.some((tag) => !Object.hasOwn(categories, tag)) ||
      new Set(item.categories).size !== item.categories.length ||
      !item.claims.length ||
      !item.sources.length
    )
      throw new Error(`Invalid case: ${item.id}`);
    for (const source of item.sources) {
      unique(source.sourceId);
      const key = source.text.trim().toLowerCase().replace(/\s+/gu, " ");
      if (!key || (documents.has(key) && documents.get(key) !== item.suite))
        throw new Error(
          `Empty or shared cross-suite source: ${source.sourceId}`,
        );
      documents.set(key, item.suite);
    }
    let end = 0;
    for (const gold of item.claims) {
      unique(gold.id);
      if (
        !verdicts.includes(gold.verdict) ||
        !gold.standalone?.trim() ||
        !gold.explanation?.trim() ||
        !["suggested", "pending"].includes(gold.review) ||
        (gold.verdict === "uncertain" && gold.review !== "suggested") ||
        !validSlice(item.answer, gold, gold.text) ||
        gold.start < end ||
        (gold.verdict !== "unsupported" && !gold.evidence.length) ||
        gold.proofSets?.some(
          (set) =>
            !set.length ||
            set.some((entry) => !validEvidence(item.sources, entry)),
        ) ||
        gold.evidence.some((entry) => !validEvidence(item.sources, entry)) ||
        new Set(gold.evidence.map((entry) => entry.passageId)).size !==
          gold.evidence.length
      )
        throw new Error(`Invalid gold claim: ${gold.id}`);
      end = gold.end;
    }
  }
}

export async function fingerprint(items: readonly unknown[]) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(items)),
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
