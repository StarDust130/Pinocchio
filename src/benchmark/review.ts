import { z } from "zod";
import { references, fixture } from "../../datasets/benchmark-v2.ts";
import {
  cases as historical,
  fingerprint,
  validEvidence,
  validSlice,
  verdicts,
  type BenchmarkCase,
} from "./data.ts";
import type { Evidence, Verdict } from "../engine/types.ts";
import { INPUT_LIMITS } from "../engine/evaluate.ts";

export const reviewVersion = "wooden-notebook-v2-draft-1" as const;

export const draft = references.map(
  ([family, title, domain, suite, categories, documents], i) => {
    const id = `wn2-${i + 1}`;
    const passages: Evidence[] = [];
    const sources = documents.map((lines, j) => {
      const sourceId = `${id}-s${j + 1}`;
      let text = "";
      for (const quote of lines) {
        if (text) text += "\n";
        const start = text.length;
        text += quote;
        passages.push({
          sourceId,
          start,
          end: text.length,
          quote,
          passageId: `${sourceId}:${start}:${text.length}`,
        });
      }
      return { sourceId, text };
    });
    const {
      output: [answer, labels, spans],
      provenance,
    } = fixture(family);
    const parts = spans ?? answer.split(/(?<=\.) /u);
    if (parts.length !== labels.length)
      throw Error(`Check segmentation for ${id}`);
    let cursor = 0;
    const claims = labels.map(
      ([verdict, sets, explanation, standalone], index) => {
        const text = parts[index],
          start = answer.indexOf(text, cursor);
        cursor = start + text.length;
        const proofs = sets.map((set) => set.map((n) => passages[n]));
        return {
          id: `${id}-c${index + 1}`,
          start,
          end: cursor,
          text,
          standalone: standalone ?? text,
          verdict,
          explanation,
          proofs,
          review: "pending" as const,
        };
      },
    );
    const capability =
      sources.reduce((sum, s) => sum + s.text.length, 0) >
      INPUT_LIMITS.reference
        ? "deep-only"
        : "common";
    return {
      id,
      title,
      domain,
      suite,
      categories,
      family,
      capability,
      sources,
      passages,
      answer,
      claims,
      provenance: provenance
        ? { kind: "generated", ...provenance }
        : {
            kind: categories.includes("adversarial")
              ? "adversarial"
              : "synthetic",
          },
    };
  },
);
type Item = (typeof draft)[number];
type Claim = Item["claims"][number];

const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu));
export function auditDraft(
  items: Item[],
  previous: Pick<BenchmarkCase, "sources" | "answer">[],
) {
  const families = new Set<string>();
  const seen = previous.flatMap((item) =>
    [item.answer, ...item.sources.map((s) => s.text)].map(words),
  );
  for (const item of items) {
    if (item.passages.some((p) => !validEvidence(item.sources, p)))
      throw Error(`Invalid original passage for ${item.id}`);
    if (families.has(item.family)) throw Error(`Reused family ${item.family}`);
    families.add(item.family);
    for (const text of [item.answer, ...item.sources.map((s) => s.text)]) {
      const set = words(text);
      for (const prior of seen) {
        let overlap = 0;
        for (const token of set) if (prior.has(token)) overlap++;
        if (overlap >= 0.8 * (prior.size + set.size - overlap))
          throw Error(`Possible leakage in ${item.title}`);
      }
      seen.push(set);
    }
    let cursor = 0;
    for (const claim of item.claims) {
      if (
        claim.start < cursor ||
        !validSlice(item.answer, claim, claim.text) ||
        !claim.explanation.trim() ||
        claim.proofs.flat().some((p) => !validEvidence(item.sources, p))
      )
        throw Error(`Invalid offsets for ${claim.id}`);
      cursor = claim.end;
    }
  }
}

// Only exact, pre-adjudicated source spans are automatically accepted.
export function adjudicate(
  item: Pick<Item, "sources">,
  gold: Pick<Claim, "proofs" | "verdict">,
  actual: { verdict: Verdict; evidence: Evidence[] },
) {
  if (actual.evidence.some((e) => !validEvidence(item.sources, e)))
    return "invalid";
  if (actual.verdict !== gold.verdict) return "wrong-verdict";
  if (!gold.proofs.length) return "not-applicable";
  const same = (a: Evidence, b: Evidence) =>
    a.sourceId === b.sourceId &&
    a.page === b.page &&
    a.start === b.start &&
    a.end === b.end;
  if (actual.evidence.some((e) => !gold.proofs.flat().some((p) => same(e, p))))
    return "unadjudicated";
  return gold.proofs.some((set) =>
    set.every((p) => actual.evidence.some((e) => same(e, p))),
  )
    ? "correct"
    : "incomplete";
}

const decision = z.strictObject({
  claimId: z.string().max(80),
  status: z.enum(["reviewed", "pending", "disputed"]),
  reviewer: z.string().trim().max(100),
  date: z.union([z.iso.date(), z.literal("")]),
  verdict: z.enum(verdicts),
  explanation: z.string().trim().min(1).max(1500),
  proofs: z.array(z.array(z.string().max(100)).min(1).max(12)).max(10),
  note: z.string().trim().max(1500),
});
const schema = z.strictObject({
  version: z.literal(reviewVersion),
  draftHash: z.string().length(64),
  decisions: z.array(decision).max(200),
});
export type Decision = z.infer<typeof decision>;
export type Review = z.infer<typeof schema>;
export function decisionsFor(items: Item[]): Decision[] {
  return items.flatMap((i) =>
    i.claims.map((c) => ({
      claimId: c.id,
      status: c.review,
      reviewer: "",
      date: "",
      verdict: c.verdict,
      explanation: c.explanation,
      proofs: c.proofs.map((set) => set.map((p) => p.passageId)),
      note: "",
    })),
  );
}

export function parseReview(value: unknown, hash: string): Review {
  const parsed = schema.safeParse(value);
  if (!parsed.success || parsed.data.draftHash !== hash)
    throw Error(
      "This file does not match the original v2 draft or review format.",
    );
  const { decisions } = parsed.data;
  let index = 0;
  for (const item of draft) {
    const passages = new Set(item.passages.map((p) => p.passageId));
    for (const original of decisionsFor([item])) {
      const d = decisions[index++];
      if (!d || d.claimId !== original.claimId)
        throw Error("A claim is missing, repeated or out of order.");
      if (
        d.status !== "pending" &&
        (!d.reviewer ||
          !d.date ||
          d.date > new Date().toISOString().slice(0, 10))
      )
        throw Error("Add a reviewer and valid UTC review date.");
      if (
        (d.verdict !== "unsupported" && !d.proofs.length) ||
        d.proofs.some(
          (set) =>
            set.some((id) => !passages.has(id)) ||
            set.length !== new Set(set).size,
        )
      )
        throw Error(`Check the selected evidence for ${d.claimId}.`);
      if (
        (d.verdict !== original.verdict ||
          d.explanation !== original.explanation ||
          JSON.stringify(d.proofs) !== JSON.stringify(original.proofs)) &&
        !d.note
      )
        throw Error("Record a reason for the correction.");
    }
  }
  if (index !== decisions.length)
    throw Error("This review contains unexpected extra decisions.");
  return parsed.data;
}

export async function freezeReview(value: unknown, approved: boolean) {
  auditDraft(draft, historical);
  const review = parseReview(value, await fingerprint(draft));
  if (!approved || review.decisions.some((d) => d.status !== "reviewed"))
    throw Error("Approve the complete review before freezing.");
  let index = 0;
  const cases = draft.map((item) => {
    const byId = new Map(item.passages.map((p) => [p.passageId, p]));
    const claims = item.claims.map((claim) => {
      const { proofs, status, claimId, ...details } = review.decisions[index++];
      return {
        ...claim,
        ...details,
        id: claimId,
        review: status,
        proofs: proofs.map((set) => set.map((id) => byId.get(id)!)),
      };
    });
    return { ...item, claims };
  });
  const hash = await fingerprint(cases);
  return {
    version: `wooden-notebook-v2-${hash.slice(0, 12)}`,
    draftHash: review.draftHash,
    fingerprint: hash,
    cases,
  };
}
