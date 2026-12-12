import { describe, expect, it } from "vitest";
import { evaluate } from "../src/engine/index.ts";
import examples from "../datasets/examples.json";
describe("Quick baseline", () => {
  for (const example of examples) {
    it(example.id, () => {
      const result = evaluate(example);
      expect(result.claims.map((c) => c.verdict)).toEqual("baselineExpected" in example ? example.baselineExpected : example.expected);
      for (const claim of result.claims) for (const evidence of claim.evidence) {
        expect(example.reference.slice(evidence.start, evidence.end)).toBe(evidence.quote);
      }
    });
  }
  it("abstains on conflicting evidence", () => {
    expect(evaluate({ reference: "Returns are allowed. Returns are not allowed.", answer: "Returns are allowed." }).claims[0].verdict).toBe("uncertain");
  });
  it("rejects empty input and unavailable modes", () => {
    expect(() => evaluate({ reference: "", answer: "Hello" })).toThrow();
    expect(() => evaluate({ reference: "Policy", answer: "Claim", mode: "deep" })).toThrow();
  });
});
