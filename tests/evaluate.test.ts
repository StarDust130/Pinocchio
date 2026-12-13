import { describe, expect, it } from "vitest";
import { evaluate } from "../src/engine/index.ts";
import examples from "../datasets/examples.json";
describe("Quick evaluation", () => {
  it("proves ordinary containment and provision claims", () => {
    const result = evaluate({
      mode: "quick",
      reference: "The emergency kit contains a compass. The guide offers a map.",
      answer: "The emergency kit contains a compass. The guide offers a map.",
    });
    expect(result.claims.map(({ verdict }) => verdict)).toEqual(["supported", "supported"]);
  });
  for (const example of examples) {
    it(example.id, () => {
      const result = evaluate(example);
      expect(result.claims.map((c) => c.verdict)).toEqual(example.expected);
      for (const claim of result.claims)
        for (const evidence of claim.evidence) {
          expect(example.reference.slice(evidence.start, evidence.end)).toBe(
            evidence.quote,
          );
        }
    });
  }
  it("abstains on conflicting evidence", () => {
    expect(
      evaluate({
        reference: "Returns are allowed. Returns are not allowed.",
        answer: "Returns are allowed.",
      }).claims[0].verdict,
    ).toBe("uncertain");
  });
  it("rejects empty input and unavailable modes", () => {
    expect(() => evaluate({ reference: "", answer: "Hello" })).toThrow();
    expect(() =>
      evaluate({ reference: "Policy", answer: "Claim", mode: "deep" }),
    ).toThrow();
  });
});

describe("verification scope", () => {
  it.each([
    [
      "The booking fee is USD 15.",
      "The booking fee is USD 15.00.",
      "supported",
    ],
    [
      "The booking fee is USD 15.",
      "The booking fee is USD 20.",
      "contradicted",
    ],
    ["The booking fee is USD 15.", "The booking fee is EUR 15.", "uncertain"],
    ["The booking fee is USD 15.", "The handling fee is USD 20.", "uncertain"],
    ["The weight limit is 15 kg.", "The weight limit is 15 lb.", "uncertain"],
    [
      "The weight limit is 15 kg.",
      "The weight limit is 20 kg.",
      "contradicted",
    ],
    [
      "The limit is 20 seats for schools.",
      "The limit is 30 seats for businesses.",
      "uncertain",
    ],
    [
      "Cancellations are allowed within 30 days of purchase.",
      "Cancellations are allowed within 60 days of purchase.",
      "contradicted",
    ],
    [
      "Cancellations are allowed within 30 days of purchase.",
      "Cancellations are allowed within 60 days of delivery.",
      "uncertain",
    ],
    [
      "Cancellations are allowed within 30 days.",
      "Cancellations are allowed within 10 days.",
      "uncertain",
    ],
    [
      "Guests may borrow tools.",
      "Guests may not borrow tools.",
      "contradicted",
    ],
    [
      "Guests may not be unable to borrow tools.",
      "Guests may borrow tools.",
      "uncertain",
    ],
    [
      "Cancellations are allowed if the seal is intact.",
      "Cancellations are not allowed if the seal is intact.",
      "contradicted",
    ],
    [
      "Cancellations are allowed if the seal is intact.",
      "Cancellations are allowed.",
      "uncertain",
    ],
    [
      "Cancellations are allowed if the seal is intact.",
      "Cancellations are allowed if the seal is intact.",
      "supported",
    ],
    [
      "Returns are allowed within 30 days. Office hours are 9 to 5. Final-sale items cannot be returned.",
      "Returns are allowed within 30 days.",
      "uncertain",
    ],
    [
      "Guests may borrow tools. Exception for evening visits.",
      "Guests may borrow tools.",
      "uncertain",
    ],
    [
      "Guests may borrow tools. They may not borrow tools.",
      "Guests may borrow tools.",
      "uncertain",
    ],
    [
      "The booking fee is USD 15. The booking fee is EUR 20.",
      "The booking fee is USD 15.",
      "uncertain",
    ],
    [
      "The booking fee is USD 15. The booking fee is USD 20.",
      "The booking fee is USD 15.",
      "uncertain",
    ],
    [
      "The booking fee is USD 15. Fees may be waived.",
      "The booking fee is USD 15.",
      "uncertain",
    ],
    ["The code is ABC.", "The code is abc.", "uncertain"],
    ["The access code is 123!", "The access code is 123.", "uncertain"],
    [
      "Customers get complimentary exchanges.",
      "Customers receive free replacements.",
      "uncertain",
    ],
    [
      "See the full terms for details.",
      "Customers receive free replacements.",
      "uncertain",
    ],
    [
      "Visitors receive free maps.",
      "Bookings are allowed within 7 days.",
      "unsupported",
    ],
    [
      "Visitors receive free maps. Tickets cost $5.",
      "Bookings are allowed within 7 days.",
      "uncertain",
    ],
  ])("%s / %s → %s", (reference, answer, expected) => {
    expect(
      evaluate({ reference, answer }).claims.map((claim) => claim.verdict),
    ).toEqual([expected]);
  });

  it("keeps the evidence that qualifies an apparent match", () => {
    const reference =
      "Tours are allowed.\r\nThe office opens at nine.\r\nTours are prohibited during storms.";
    const [claim] = evaluate({
      reference,
      answer: "Tours are allowed.",
    }).claims;
    expect(claim).toMatchObject({
      verdict: "uncertain",
      ruleId: "scope-unresolved",
    });
    expect(claim.evidence.map(({ quote }) => quote)).toEqual([
      "Tours are allowed.",
      "Tours are prohibited during storms.",
    ]);
  });

  it("splits self-contained assertions and preserves exact UTF-16 spans", () => {
    const reference =
      "  🧰 Tools are allowed.\r\nGuests may not borrow drills.";
    const answer = "  🧰 Tools are allowed, and Guests may borrow drills.\r\n";
    const result = evaluate({ reference, answer });
    expect(result.counts).toEqual({
      supported: 1,
      contradicted: 1,
      unsupported: 0,
      uncertain: 0,
    });
    expect(result.groundedness).toBe(0.5);
    expect(result.claims.map(({ text }) => text)).toEqual([
      "🧰 Tools are allowed",
      "Guests may borrow drills.",
    ]);
    for (const claim of result.claims) {
      expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
      for (const evidence of claim.evidence) {
        expect(reference.slice(evidence.start, evidence.end)).toBe(
          evidence.quote,
        );
        expect(evidence.sourceId).toBe("reference");
        expect(evidence.passageId).toBe(`reference:${evidence.start}`);
      }
    }
    expect(evaluate({ reference, answer })).toEqual(result);
  });

  it("keeps a compound claim with a shared condition visible", () => {
    const answer =
      "If booked in advance, guests may borrow drills and use saws.";
    const result = evaluate({ reference: answer, answer });
    expect(result.claims).toMatchObject([
      { text: answer, verdict: "uncertain", ruleId: "compound-claim" },
    ]);
    expect(result.warnings.some((warning) => /compound/i.test(warning))).toBe(
      true,
    );
  });

  it("scores a non-factual answer as N/A", () => {
    const answer = "Hello! Are tools available? Thanks!";
    expect(evaluate({ reference: answer, answer })).toMatchObject({
      claims: [],
      groundedness: null,
      counts: { supported: 0, contradicted: 0, unsupported: 0, uncertain: 0 },
    });
  });
});

describe("conservative boundaries", () => {
  it.each([
    [
      "Guests may borrow tools if supervised if trained.",
      "Guests may borrow tools if supervised.",
      "uncertain",
    ],
    ["Batteries may overheat.", "Batteries may not overheat.", "uncertain"],
    [
      "The booking fee is $10. The booking fee is $20.",
      "The booking fee is $30.",
      "uncertain",
    ],
    [
      "Tools are allowed. The policy applies to staff.",
      "Tools are allowed.",
      "uncertain",
    ],
    [
      "Confirm that the code is ABC.",
      "Confirm that the code is ABC.",
      "uncertain",
    ],
    ["Premium members:\nShipping is free.", "Shipping is free.", "uncertain"],
    [
      "Guests may borrow drills after 5 pm. Staff may use saws.",
      "Staff may use saws, and Guests may borrow drills after 5 pm.",
      "uncertain",
    ],
  ])("%s / %s → %s", (reference, answer, expected) => {
    expect(
      evaluate({ reference, answer }).claims.map(({ verdict }) => verdict),
    ).toEqual([expected]);
  });

  it("retains a standalone number rather than dropping it as a list marker", () => {
    const result = evaluate({ reference: "The number is 1.", answer: "1." });
    expect(result.claims).toMatchObject([
      { text: "1.", start: 0, end: 2, verdict: "uncertain" },
    ]);
  });

  it("handles mixed punctuation, numbered items and source offsets", () => {
    const reference =
      "1. Tools are allowed.\r\n2. Guests may not borrow drills.";
    const answer = "  1. Tools are allowed.\n2. Guests may borrow drills.";
    const result = evaluate({ reference, answer });
    expect(result.claims.map(({ verdict }) => verdict)).toEqual([
      "supported",
      "contradicted",
    ]);
    for (const claim of result.claims) {
      expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
      expect(claim.evidence).toHaveLength(1);
      for (const evidence of claim.evidence) {
        expect(reference.slice(evidence.start, evidence.end)).toBe(
          evidence.quote,
        );
      }
    }
  });

  it.each([
    [undefined, /must be text strings/],
    [null, /must be text strings/],
    [{ reference: {}, answer: "answer" }, /must be text strings/],
    [{ reference: "reference", answer: 15 }, /must be text strings/],
    [{ reference: "reference", answer: " \n " }, /Enter an AI answer/],
    [{ reference: "a".repeat(50_001), answer: "answer" }, /reference exceeds/],
    [{ reference: "reference", answer: " ".repeat(5_001) }, /answer exceeds/],
    [{ reference: "reference", answer: "answer", mode: "" }, /Only Quick/],
  ])("rejects invalid input (%#)", (input, expected) => {
    expect(() => evaluate(input as Parameters<typeof evaluate>[0])).toThrow(
      expected,
    );
  });
});

it("verifies independent clauses in the reference and answer", () => {
  const reference =
    "Visitors may borrow helmets and Visitors may reserve bikes.";
  const [first, second] = evaluate({ reference, answer: reference }).claims;
  expect(first).toMatchObject({
    text: "Visitors may borrow helmets",
    verdict: "supported",
    evidence: [{ quote: "Visitors may borrow helmets" }],
  });
  expect(second).toMatchObject({
    text: "Visitors may reserve bikes.",
    verdict: "supported",
    evidence: [{ quote: "Visitors may reserve bikes." }],
  });
});

it("checks a later restriction even when it uses different words", () => {
  const reference =
    "Remote access is allowed. Some material is restricted to onsite use.";
  expect(
    evaluate({ reference, answer: "Remote access is allowed." }).claims,
  ).toMatchObject([{ verdict: "uncertain", ruleId: "scope-unresolved" }]);
});
