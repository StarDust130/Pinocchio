import { readFileSync, readdirSync } from "node:fs";
import examples from "../datasets/examples.json";
import semantic from "../datasets/semantic-examples.json";
import validation from "../datasets/semantic-validation.json";
import heldOut from "../datasets/phase1-held-out.json";
import audit from "../datasets/engineering-audit.json";
import diagnostic from "../datasets/engineering-audit-fresh.json";
import { describe, expect, it } from "vitest";
import { cases, fingerprint } from "../src/benchmark/data";
import {
  draft,
  auditDraft,
  adjudicate,
  decisionsFor,
  parseReview,
  freezeReview,
  reviewVersion,
} from "../src/benchmark/review";

describe("Wooden Notebook v2 drafts", () => {
  it("preserves splits, explicit generation provenance, historical isolation and valid slices", async () => {
    auditDraft(draft, cases);
    expect(draft).toHaveLength(30);
    expect(draft.filter((c) => c.suite === "held-out")).toHaveLength(18);
    expect(draft.filter((c) => c.provenance.kind === "generated")).toHaveLength(
      14,
    );
    expect(draft.some((c) => c.capability === "deep-only")).toBe(true);
    expect(
      draft.flatMap((c) => c.claims).every((c) => c.review === "pending"),
    ).toBe(true);
    expect(await fingerprint(draft)).toBe(
      "dbd06c03d8e0bb6e3bb528c0358aa80a4b629b8bfdd3b33da502e12c6b2d150e",
    );
  });
  it("checks Playground, prior diagnostic and development examples for overlap", () => {
    const earlier = [...examples, ...semantic, ...validation, ...heldOut];
    for (const [, reference, answer] of [
      ...Object.values(audit).flat(),
      ...diagnostic,
    ]) {
      if (typeof reference !== "string" || typeof answer !== "string")
        throw Error("Unexpected diagnostic format");
      earlier.push({ ...examples[0], reference, answer });
    }
    for (const name of readdirSync("public/deep").filter((n) =>
      n.endsWith(".challenges.json"),
    )) {
      const records: { answer: string }[] = JSON.parse(
        readFileSync("public/deep/" + name, "utf8"),
      );
      const index = JSON.parse(
        readFileSync(
          "public/deep/" + name.replace(".challenges.json", ".index.json"),
          "utf8",
        ),
      );
      const reference = index.pageData
        .map((p: { text: string }) => p.text)
        .join(" ");
      for (const { answer } of records)
        earlier.push({ ...examples[0], reference, answer });
    }
    auditDraft(
      draft,
      earlier.map(({ reference, answer }) => ({
        sources: [{ sourceId: "historical", text: reference }],
        answer,
      })),
    );
  });
  it("rejects family reuse, near-duplicate answers and invalid ranges", () => {
    const changed = structuredClone(draft);
    changed[9].family = changed[0].family;
    expect(() => auditDraft(changed, [])).toThrow(/family/);
    const other = { ...cases[0], answer: draft[0].answer + " Indeed." };
    expect(() => auditDraft(draft, [other])).toThrow(/leakage/);
    const invalid = structuredClone(draft);
    invalid[0].claims[1].proofs[1][0].start++;
    expect(() => auditDraft(invalid, [])).toThrow();
  });
  it("requires every part of one sufficient set and validates quote provenance", () => {
    const item = draft[0],
      gold = item.claims[1];
    expect(
      adjudicate(item, gold, {
        verdict: gold.verdict,
        evidence: gold.proofs[1],
      }),
    ).toBe("correct");
    const and = draft[3].claims[1];
    expect(
      adjudicate(draft[3], and, {
        verdict: and.verdict,
        evidence: and.proofs[0].slice(1),
      }),
    ).toBe("incomplete");
    expect(
      adjudicate(draft[3], and, {
        verdict: and.verdict,
        evidence: and.proofs[0],
      }),
    ).toBe("correct");
    expect(
      adjudicate(item, gold, {
        verdict: gold.verdict,
        evidence: item.claims[0].proofs[0],
      }),
    ).toBe("unadjudicated");
    expect(
      adjudicate(item, gold, {
        verdict: gold.verdict,
        evidence: [{ ...gold.proofs[0][0], quote: "invented" }],
      }),
    ).toBe("invalid");
  });
  it("binds imports and explicit approval to the exact draft and all claim decisions", async () => {
    const review = {
      version: reviewVersion,
      draftHash: await fingerprint(draft),
      decisions: decisionsFor(draft),
    };
    expect(parseReview(review, review.draftHash)).toEqual(review);
    expect(() => parseReview(review, "another")).toThrow();
    expect(() =>
      parseReview(
        { ...review, decisions: review.decisions.slice(1) },
        review.draftHash,
      ),
    ).toThrow();
    await expect(freezeReview(review, true)).rejects.toThrow();
    for (const d of review.decisions)
      Object.assign(d, {
        status: "reviewed",
        reviewer: "Test reviewer",
        date: "2025-01-01",
      });
    await expect(freezeReview(review, false)).rejects.toThrow();
    const frozen = await freezeReview(review, true);
    expect(frozen.fingerprint).toBe(await fingerprint(frozen.cases));
    review.decisions[0].verdict = "contradicted";
    expect(() => parseReview(review, review.draftHash)).toThrow(/reason/);
    review.decisions[0].note = "Test revision";
    const corrected = await freezeReview(review, true);
    expect(corrected.version).not.toBe(frozen.version);
    review.decisions[0].proofs = [["invalid"]];
    expect(() => parseReview(review, review.draftHash)).toThrow();
  });
});
