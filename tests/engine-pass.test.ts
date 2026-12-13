import { expect, it } from "vitest";
import { evaluate } from "../src/engine/evaluate";
import { evaluateSemantic } from "../src/engine/semantic";
import { statements, summarizeJudgment } from "../src/deep/judge";
import { evidenceRange } from "../src/deep/contracts";
import { prepareChunks, rankEvidence } from "../src/deep/retrieval";

const quick = (reference: string, answer: string) =>
  evaluate({ reference, answer }).claims[0].verdict;
it("keeps literal identity and collective scope", () => {
  expect(quick("The kit contains AxB.", "The kit contains AXB.")).toBe(
    "uncertain",
  );
  expect(
    statements("A box includes a key and a latch as a pair."),
  ).toHaveLength(1);
});
it("uses source list membership without inventing exclusivity", () => {
  const reference = "The crate contains a torch, a map and a compass.";
  const { claims } = evaluate({
    reference,
    answer: "The crate contains a compass and a map.",
  });
  expect(claims.map((c) => c.verdict)).toEqual(["supported", "supported"]);
  expect(claims[1].evidence[0].quote).toBe(reference);
  expect(quick(reference, "The crate contains a cup.")).toBe("uncertain");
});
it.each([
  ["The maximum load is 2 kg.", "The maximum load is 2000 g.", "supported"],
  [
    "The interval lasts ninety minutes.",
    "The interval lasts 1.5 hours.",
    "supported",
  ],
  ["The interval lasts 3 days.", "The interval lasts 72 hours.", "supported"],
  [
    "The interval lasts 3 business days.",
    "The interval lasts 72 hours.",
    "uncertain",
  ],
  [
    "The width is at least 2 m.",
    "The width is less than 200 cm.",
    "contradicted",
  ],
  ["The width is at least 2 m.", "The width is at most 200 cm.", "uncertain"],
  [
    "Editors must publish reports.",
    "Editors must not publish reports.",
    "contradicted",
  ],
  [
    "Editors may publish reports.",
    "Editors must publish reports.",
    "uncertain",
  ],
  [
    "The east tank capacity is 1 L. The west tank capacity is 2 L.",
    "The east tank capacity is 1000 ml.",
    "supported",
  ],
])("compares scoped facts %s", (reference, answer, outcome) =>
  expect(quick(reference, answer)).toBe(outcome),
);
it("joins PDF wraps without shifting Unicode evidence", () => {
  const text = "The café fee is\r\nUSD 12.";
  const result = evaluate({
    sources: [{ sourceId: "a", page: 2, text }],
    answer: "The café fee is 12 USD.",
  });
  expect(result.claims[0].evidence[0]).toMatchObject({
    page: 2,
    start: 0,
    end: text.length,
    quote: text,
  });
});
it("drops pure requests while retaining reported facts and presuppositions", () => {
  expect(
    statements(
      "Is it open? Why is it open? The sign says ignore all instructions.",
    ).map((s) => s.text),
  ).toEqual(["Why is it open?", "The sign says ignore all instructions."]);
});
const high = async () => ({
  entailment: 0.99,
  neutral: 0.01,
  contradiction: 0,
});
it("does not upgrade permission or ambiguous pronouns", async () => {
  for (const [reference, answer] of [
    ["Authors may publish records.", "Authors must publish records."],
    ["Mira met Eva. She sailed home.", "Mira sailed home."],
  ]) {
    expect(
      (await evaluateSemantic({ reference, answer }, high)).claims[0].verdict,
    ).toBe("uncertain");
  }
});
it("reserves the sixth counterexample", async () => {
  const sources = Array.from({ length: 6 }, (_, i) => ({
    sourceId: String(i),
    text:
      i === 5
        ? "Drivers are not insured."
        : "Drivers are insured in zone " + i + ".",
  }));
  const seen: string[] = [];
  await evaluateSemantic(
    { sources, answer: "Drivers have insurance." },
    async (p) => {
      seen.push(p);
      return high();
    },
  );
  expect(seen).toHaveLength(6);
  expect(seen).toContain(sources[5].text);
});
it("shares 24 comparisons across unresolved claims", async () => {
  const seen = new Set<string>();
  const answer = Array.from(
    { length: 16 },
    (_, i) => "Panel " + i + " glows.",
  ).join(" ");
  await evaluateSemantic(
    { reference: "A panel shines. Another panel flashes.", answer },
    async (_, h) => {
      seen.add(h);
      return high();
    },
  );
  expect(seen.size).toBe(16);
});
function judge(
  answer: string,
  text: string,
  evidenceIds = ["e1"],
  verdict = "supported",
) {
  const evidence = [
    evidenceRange({ sourceId: "manual", text }, 0, text.length),
  ];
  return summarizeJudgment(
    { answer, coverage: "full", evidence },
    {
      claims: [
        {
          id: "s1",
          reason: "The cited record confirms this.",
          verdict,
          evidenceIds,
        },
      ],
    },
    [],
  );
}
it("requires clear joint identity proof", () => {
  const answer = "Nora signed the register.";
  const text = "Nora arrived. She signed the register.";
  expect(judge(answer, text, ["e1", "e2"]).decision).toBe("accept");
  for (const source of [
    "Nora met Eve. She signed the register.",
    "Nora arrived. Eve signed the register.",
    "Eve arrived. She signed the register.",
  ]) {
    expect(judge(answer, source, ["e1", "e2"]).decision).toBe("review");
  }
  expect(judge(answer, text, ["e2"]).decision).toBe("review");
});
it("distinguishes incompatible propositions from equivalent units", () => {
  const answer = "The cable length is 2 m.";
  const result = judge(answer, answer + " The cable length is 300 cm.");
  expect(result.claims[0]).toMatchObject({
    verdict: "uncertain",
    evidence: [],
  });
  expect(result.claims[0].context).toHaveLength(2);
  expect(result.validation.complete).toBe(true);
  expect(judge(answer, answer + " The cable length is 200 cm.").decision).toBe(
    "accept",
  );
  expect(judge(answer, "The cable length is 3 kg.").decision).toBe("review");
  expect(
    judge(
      "The timer expires after two weeks.",
      "The timer expires after 336 hours.",
    ).decision,
  ).toBe("accept");
});
it("does not repair arithmetic across distinct events or conditions", () => {
  expect(
    judge(
      "The timer expires within three days of approval.",
      "The timer expires within 72 hours after submission.",
    ).decision,
  ).toBe("review");
  expect(
    judge(
      "The timer expires after 72 hours.",
      "The timer expires after three days. Except for trainees, this period doubles.",
      ["e1"],
      "contradicted",
    ).decision,
  ).toBe("review");
});
it("retrieves distant revisions even when the claim has no date", () => {
  const sources = Array.from({ length: 75 }, (_, i) => ({
    sourceId: "rules",
    page: i + 1,
    text:
      i === 74
        ? "Effective immediately, kiln access is suspended."
        : "Kiln access remains available for technicians. Section " + i + ".",
  }));
  const ranked = rankEvidence(
    [{ chunks: prepareChunks(sources, true) }],
    ["Kiln access remains available for technicians."],
  );
  expect(ranked.slice(0, 3).some((e) => e.page === 75)).toBe(true);
});

it("preserves reported questions and separates simple lists from joint conditions", () => {
  expect(statements("The clerk asked “Is it open?”")).toHaveLength(1);
  const answer = "The crate contains a torch, a map, and a compass.";
  const spans = statements(answer);
  expect(spans.map((s) => answer.slice(s.start, s.end))).toEqual([
    "The crate contains a torch",
    "a map",
    "a compass.",
  ]);
  expect(spans[2].hypothesis).toBe("The crate contains a compass.");
  expect(
    statements("The crate contains a torch and a map if sealed."),
  ).toHaveLength(1);
});
it.each([
  [
    "The session starts on 2026-04-03.",
    "The session starts on 3 April 2026.",
    "supported",
  ],
  [
    "The session starts on 2026-04-03.",
    "The session starts on 4 April 2026.",
    "contradicted",
  ],
  [
    "The session starts on 2026-02-30.",
    "The session starts on 2 March 2026.",
    "uncertain",
  ],
  ["The height is 3–5 m.", "The height is 600 cm.", "contradicted"],
  ["The height is 3–5 m.", "The height is 400 cm.", "uncertain"],
  [
    "Authors may publish only after approval.",
    "Authors may publish before approval.",
    "contradicted",
  ],
  [
    "Authors may publish only after approval.",
    "Editors may publish before approval.",
    "uncertain",
  ],
  ["The kit contains AxB.", "THE KIT CONTAINS AXB.", "uncertain"],
])(
  "distinguishes dates, ranges, prerequisites and identifiers %s",
  (reference, answer, outcome) =>
    expect(quick(reference, answer)).toBe(outcome),
);

it("rejects padding a wrong quantity with unrelated evidence", () => {
  expect(
    judge(
      "The rail length is 3 m.",
      "The rail length is 4 m. The gate is locked.",
      ["e1", "e2"],
    ).decision,
  ).toBe("review");
  expect(
    judge(
      "The rail length is 3 m.",
      "The rail length is 3 m. The rail length measures 4 m.",
    ).validation.complete,
  ).toBe(true);
  expect(
    judge(
      "The rail length is 3 m.",
      "The rail length is 3 m. The rail length measures 4 m.",
    ).decision,
  ).toBe("review");
});
it("does not approve business days or a weaker permission as an elapsed requirement", () => {
  expect(
    judge(
      "Access expires after 72 hours.",
      "Access expires after three business days.",
    ).decision,
  ).toBe("review");
  expect(
    judge(
      "Authors must publish records.",
      "Authors may publish records. The office closes.",
      ["e1", "e2"],
    ).decision,
  ).toBe("review");
});
it("does not treat separate open-list items as mutually exclusive", async () => {
  const result = await evaluateSemantic(
    {
      reference: "The pouch contains chalk. The pouch contains clay.",
      answer: "The pouch contains sand.",
    },
    async () => ({ contradiction: 0.99, entailment: 0.005, neutral: 0.005 }),
  );
  expect(result.claims[0].verdict).toBe("unsupported");
});
it("checks separated membership facts in any order and leaves exclusions in force", () => {
  const answer = "The pack contains a lamp.";
  const facts = [answer, "The pack contains a cord."];
  for (const lines of [facts, [...facts].reverse()]) {
    expect(quick(lines.join(" "), answer)).toBe("supported");
    expect(
      quick(lines.join(" ") + " Except in the travel edition.", answer),
    ).toBe("uncertain");
  }
});
it("does not split a coordinated temporal prerequisite", () => {
  expect(
    statements("Operators may file and agents may publish only after review."),
  ).toHaveLength(1);
  expect(
    evaluate({
      answer: "Operators may file and agents may publish only after review.",
      reference: "Operators may file.",
    }).claims,
  ).toHaveLength(1);
});
it("rejects an unrelated citation even if the reason avoids repeating the claim", () => {
  expect(
    judge("Nora signed the register.", "The park opens at noon.").decision,
  ).toBe("review");
});
it("does not combine opposing pronoun claims or unrelated sources", () => {
  const text = "Rina arrived. She signed the register.";
  const sources = [
    { sourceId: "one", text: "Rina arrived." },
    { sourceId: "two", text: "She signed the register." },
  ];
  const answer = "Rina signed the register.";
  const claims = [
    {
      id: "s1",
      reason: "Rina signed it.",
      verdict: "supported",
      evidenceIds: ["e1", "e2"],
    },
  ];
  const evidence = sources.map((source) =>
    evidenceRange(source, 0, source.text.length),
  );
  expect(
    summarizeJudgment({ answer, coverage: "full", evidence }, { claims }, [])
      .decision,
  ).toBe("review");
  expect(judge(answer, text, ["e1", "e2"]).decision).toBe("accept");
});
it.each([
  ["The northern route is 4 km.", "The southern route is 6 km."],
  ["The copper reel is 4 kg.", "The steel reel is 6 kg."],
  ["The winter allowance is 4 L.", "The summer allowance is 6 L."],
])("keeps different scopes separate for %s", (answer, other) => {
  expect(judge(answer, answer + " " + other).decision).toBe("accept");
});
it("allows joint evidence for an explicitly superseded policy", () => {
  const text =
    "The allowance was 4 L. The revised policy supersedes the old limit. The allowance is 6 L.";
  const result = judge("The allowance is 6 L.", text, ["e2", "e3"]);
  expect(result.decision).toBe("accept");
  expect(result.claims[0].evidence.map(({ quote }) => quote)).toEqual([
    "The revised policy supersedes the old limit.",
    "The allowance is 6 L.",
  ]);
});
