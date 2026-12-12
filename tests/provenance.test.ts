import { expect, it } from "vitest";
import { evaluate } from "../src/engine/index.ts";

it("keeps duplicate text and differing page offsets distinct", () => {
  const sources = [
    { sourceId: "terms-a", page: 1, text: "The entry fee is EUR 10." },
    { sourceId: "terms-b", page: 2, text: "  The entry fee is EUR 10." },
    { sourceId: "terms-b", page: 3, text: "The entry fee is EUR 20." },
  ];
  const [claim] = evaluate({
    sources,
    answer: "The entry fee is EUR 10.",
  }).claims;
  expect(claim.ruleId).toBe("conflicting-evidence");
  expect(claim.evidence).toMatchObject([
    { sourceId: "terms-a", page: 1 },
    { sourceId: "terms-b", page: 3 },
  ]);
  for (const evidence of claim.evidence) {
    const source = sources.find(
      ({ sourceId, page }) =>
        sourceId === evidence.sourceId && page === evidence.page,
    );
    expect(source?.text.slice(evidence.start, evidence.end)).toBe(
      evidence.quote,
    );
  }
});

it("carries a qualifying passage on the next page into the decision", () => {
  const sources = [
    { sourceId: "booking", page: 1, text: "Guests may borrow bikes." },
    {
      sourceId: "booking",
      page: 2,
      text: "Guests may not borrow bikes if the paths are icy.",
    },
  ];
  const [claim] = evaluate({ sources, answer: sources[0].text }).claims;
  expect(claim.verdict).toBe("uncertain");
  expect(claim.evidence.map(({ page }) => page)).toEqual([1, 2]);
});

it("abstains on an apparent match cut off by a page break", () => {
  const sources = [
    { sourceId: "booking", page: 1, text: "Guests may borrow bikes" },
    { sourceId: "booking", page: 2, text: "if the paths are clear." },
  ];
  expect(
    evaluate({ sources, answer: "Guests may borrow bikes." }).claims[0],
  ).toMatchObject({
    verdict: "uncertain",
    evidence: [
      { page: 1, quote: sources[0].text },
      { page: 2, quote: sources[1].text },
    ],
  });
});

it("rejects ambiguous source addresses", () => {
  const source = {
    sourceId: "booking",
    page: 1,
    text: "Guests may borrow bikes.",
  };
  expect(() =>
    evaluate({ sources: [source, source], answer: source.text }),
  ).toThrow(/Duplicate/);
});
