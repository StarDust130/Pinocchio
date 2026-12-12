import { expect, it } from "vitest";
import { evaluate } from "../src/engine/index.ts";

it("separates a measured property from another fact sharing one topic word", () => {
  const reference =
    "The canopy support height is 4 metres. The canopy supplier publishes instructions.";
  const answer = "The canopy support height is 400 cm.";
  expect(evaluate({ reference, answer }).claims[0].verdict).toBe("supported");
  expect(
    evaluate({ reference: reference + " Only for the outdoor model.", answer })
      .claims[0].verdict,
  ).toBe("uncertain");
});

it("keeps price evidence separate from unrelated permissions about the same item", () => {
  const reference =
    "The studio pass costs €18. Buyers can print their studio pass at home.";
  expect(
    evaluate({
      reference,
      answer: "The studio pass costs €18. The studio pass costs €20.",
    }).claims.map(({ verdict }) => verdict),
  ).toEqual(["supported", "contradicted"]);
  expect(
    evaluate({
      reference: reference + " Listed prices exclude tax.",
      answer: "The studio pass costs €18.",
    }).claims[0].verdict,
  ).toBe("uncertain");
});

it.each([
  ["The studio is open.", "THE STUDIO IS  OPEN!", "supported"],
  [
    "The trail length is 1 kilometre.",
    "The trail length is 1,000 metres.",
    "supported",
  ],
  [
    "Mira lives in Lisbon. Mira is 27 years old.",
    "Mira is 29 years old. Mira doesn't live in Lisbon.",
    "contradicted",
  ],
  [
    "The north gate is open. The pump is working.",
    "The north gate is open, and the pump is working.",
    "supported",
  ],
])(
  "checks straightforward variations without changing quote offsets",
  (reference, answer, verdict) => {
    const report = evaluate({ reference, answer });
    expect(report.claims.map((claim) => claim.verdict)).toEqual(
      Array.from(
        { length: /and|\. Mira/u.test(answer) ? 2 : 1 },
        () => verdict,
      ),
    );
    for (const claim of report.claims) {
      expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
      for (const evidence of claim.evidence)
        expect(reference.slice(evidence.start, evidence.end)).toBe(
          evidence.quote,
        );
    }
  },
);

it.each([
  [
    "Exchanges are allowed within 2 weeks of delivery.",
    "Exchanges are allowed within 14 days of delivery.",
    "supported",
  ],
  [
    "Exchanges are allowed within 2 weeks of delivery.",
    "Exchanges are allowed within 15 days of delivery.",
    "contradicted",
  ],
  [
    "Exchanges are allowed within 2 weeks of delivery.",
    "Exchanges are allowed within 14 days of purchase.",
    "uncertain",
  ],
  [
    "Cancellations are allowed within 1 month.",
    "Cancellations are allowed within 30 days.",
    "uncertain",
  ],
  ["The baggage limit is 1.5 kg.", "The baggage limit is 1,500 g", "supported"],
  [
    "The baggage limit is 1.5 kg.",
    "The baggage limit is 1,501 g.",
    "contradicted",
  ],
  [
    "The sample weight is 999,999.000001 kg.",
    "The sample weight is 999,999,000.001 g.",
    "supported",
  ],
  [
    "The sample weight is 999,999.000001 kg.",
    "The sample weight is 999,999,000.001001 g.",
    "contradicted",
  ],
  ["The bottle capacity is 1 mL.", "The bottle capacity is 1 ML.", "uncertain"],
  [
    "The event deposit is USD 1,250.00.",
    "the event deposit IS 1250 usd",
    "supported",
  ],
  [
    "The event deposit is USD 1,250.00.",
    "The event deposit is USD 12,50.00.",
    "uncertain",
  ],
  ["The event deposit is CAD 50.", "The event deposit is $50.", "uncertain"],
  ["The permit fee is $500.", "the permit fee is\t $ 500", "supported"],
  ["The storage code is A  B.", "The storage code is A B.", "uncertain"],
  [
    "The Model X storage limit is 100 g.",
    "The Model x storage limit is 100 g.",
    "uncertain",
  ],
  [
    "For weekend sessions.\r\nThe course deposit is USD 50.",
    "The course deposit is USD 50.",
    "uncertain",
  ],
  [
    "The annual charge is USD 600. Listed prices exclude tax.",
    "The annual charge is USD 600.",
    "uncertain",
  ],
  [
    "Visitors may use the reading room. Access is reserved exclusively for members.",
    "Visitors may use the reading room.",
    "uncertain",
  ],
  [
    "Swaps are allowed within 2 weeks.",
    "Patrons get 14 days to request exchanges.",
    "uncertain",
  ],
  [
    "Permit renewals are allowed within 14 days.",
    "Visitors receive printed maps.",
    "unsupported",
  ],
  [
    "Permit renewals are allowed within 14 days. See other published terms.",
    "Visitors receive printed maps.",
    "uncertain",
  ],
])("%s / %s → %s", (reference, answer, expected) => {
  expect(
    evaluate({ reference, answer }).claims.map(({ verdict }) => verdict),
  ).toEqual([expected]);
});

it("preserves answer scope across a heading and subsequent clauses", () => {
  const reference = "The course deposit is USD 50. Guests may borrow drills.";
  const answer =
    "For weekend courses:\r\nThe course deposit is USD 50.\r\nGuests may borrow drills.";
  const report = evaluate({ reference, answer });
  expect(report.claims.map(({ text, verdict }) => [text, verdict])).toEqual([
    ["The course deposit is USD 50.", "uncertain"],
    ["Guests may borrow drills.", "uncertain"],
  ]);
  expect(report).toMatchObject({
    groundedness: 0,
    counts: { supported: 0, contradicted: 0, unsupported: 0, uncertain: 2 },
  });
  expect(report.warnings.join(" ")).toMatch(/0%.*no claims.*supported/i);
  for (const claim of report.claims) {
    expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
  }
});

it("keeps original Unicode, list and line-ending offsets through normalization", () => {
  const reference =
    "  🧳 The bag weight is 1,500 g.\r\n2. The event deposit is EUR 1,200.00.";
  const answer =
    "1. 🧳 The bag weight is\t1.5 kg.\r\n2. the event deposit is 1200 eur";
  const report = evaluate({ reference, answer });
  expect(report.claims.map(({ verdict }) => verdict)).toEqual([
    "supported",
    "supported",
  ]);
  for (const claim of report.claims) {
    expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
    expect(claim.evidence).toHaveLength(1);
    const [evidence] = claim.evidence;
    expect(evidence.passageId).toBe(`reference:${evidence.start}`);
    expect(reference.slice(evidence.start, evidence.end)).toBe(evidence.quote);
  }
});

it("does not detach a scope fragment after the apparent claim", () => {
  const reference = "The course deposit is USD 50.";
  const answer = "The course deposit is USD 50.\r\nMembers only.";
  const report = evaluate({ reference, answer });
  expect(report.claims.map(({ text, verdict }) => [text, verdict])).toEqual([
    ["The course deposit is USD 50.", "uncertain"],
    ["Members only.", "uncertain"],
  ]);
});
