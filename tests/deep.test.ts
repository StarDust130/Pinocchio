import { describe, expect, it } from "vitest";
import { applyDecisionPolicy, validateJudgment } from "../src/deep/judge";
import { evidenceRange } from "../src/deep/contracts";

const source = {
  sourceId: "handbook",
  page: 9,
  text: "Returns are free only for unopened orders.",
};
const evidence = evidenceRange(source, 0, source.text.length);
const raw = (evidenceIds = ["e1"]) => ({
  id: "s1",
  verdict: "supported" as const,
  evidenceIds,
  reason: "The handbook states the policy.",
});

describe("Deep evidence integrity", () => {
  it("preserves exact UTF-16 answer and cross-page evidence ranges", () => {
    const answer = "📦 Returns are free only for unopened orders.";
    const second = {
      sourceId: "addendum",
      page: 12,
      text: "Keep the order seal intact.",
    };
    const other = evidenceRange(second, 0, second.text.length);
    const findings = validateJudgment(
      { answer, coverage: "full", evidence: [evidence, other] },
      {
        claims: [raw(["e1", "e2"])],
      },
    );
    expect(findings[0]).toMatchObject({
      id: `claim:0:${answer.length}`,
      start: 0,
      end: answer.length,
      verdict: "supported",
      evidence: [evidence, other],
    });
  });

  it("blocks approval when a judge drops a material qualifier or invents a citation", () => {
    const answer = source.text;
    const input = { answer, coverage: "full" as const, evidence: [evidence] };
    for (const claim of [{ ...raw(), text: "Returns are free" }, raw(["invented"])]) {
      const claims = validateJudgment(input, { claims: [claim] });
      expect(claims.every((item) => item.verdict === "uncertain")).toBe(true);
      expect(applyDecisionPolicy(claims)).toBe("review");
    }
  });

  it("reserves unsupported for full references and rejects important contradicted claims", () => {
    const answer = "Returns cost $10.";
    const input = {
      answer,
      coverage: "retrieved" as const,
      evidence: [evidence],
    };
    expect(
      validateJudgment(input, {
        claims: [{ ...raw([]), verdict: "unsupported" }],
      })[0].verdict,
    ).toBe("uncertain");
    const supported = validateJudgment(
      { ...input, answer: source.text, coverage: "full" },
      { claims: [raw()] },
    );
    expect(applyDecisionPolicy(supported, { incomplete: true })).toBe("review");
    expect(
      applyDecisionPolicy([
        ...supported,
        { ...supported[0], id: "another", verdict: "contradicted" },
      ]),
    ).toBe("reject");
  });
});

it("rejects obsolete offset output locally", () => {
  const response = {
    claims: [
      {
        text: "Sample claim.",
        start: 5001,
        verdict: "supported",
        reason: "Sample.",
        evidenceIds: [],
      },
    ],
  };
  expect(validateJudgment({ answer: source.text, coverage: "full", evidence: [evidence] }, response)[0].status)
    .toBe("missing-judgment");
});
