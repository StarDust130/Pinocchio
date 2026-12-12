import { describe, expect, it } from "vitest";
import cases from "../datasets/phase1-held-out.json";
import { evaluate } from "../src/engine/index.ts";

describe("Phase 1 held-out documents", () => {
  for (const example of cases) {
    it(example.id, () => {
      const result = evaluate(example);
      expect(result.claims.map((claim) => claim.verdict)).toEqual(
        example.expected,
      );
      for (const claim of result.claims) {
        expect(example.answer.slice(claim.start, claim.end)).toBe(claim.text);
        for (const evidence of claim.evidence) {
          expect(example.reference.slice(evidence.start, evidence.end)).toBe(
            evidence.quote,
          );
        }
      }
    });
  }
});
