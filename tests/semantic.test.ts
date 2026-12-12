import { expect, it, vi } from "vitest";
import { evaluateSemantic } from "../src/engine/semantic.ts";
import { evaluate } from "../src/engine/index.ts";

const entailment = { entailment: 0.98, contradiction: 0.01, neutral: 0.01 };
const contradiction = { entailment: 0.01, contradiction: 0.98, neutral: 0.01 };
const neutral = { entailment: 0.01, contradiction: 0.01, neutral: 0.98 };

it.each([
  ["Iris paints landscapes.", "Jasper paints landscapes."],
  [
    "The tool box contains a file and a ruler.",
    "The tool box contains a drill.",
  ],
])(
  "does not mistake a new detail for a contradiction (%s)",
  async (reference, answer) => {
    expect(
      (await evaluateSemantic({ reference, answer }, async () => contradiction))
        .claims[0].verdict,
    ).toBe("unsupported");
  },
);

it("uses the same unit conversions as Quick when checking a paraphrase", async () => {
  const reference = "The poster measures 2 metres across.";
  const answer = "The poster is 200 cm wide.";
  expect(
    (await evaluateSemantic({ reference, answer }, async () => entailment))
      .claims[0].verdict,
  ).toBe("supported");
  expect(
    (
      await evaluateSemantic(
        { reference, answer: answer.replace("200", "201") },
        async () => entailment,
      )
    ).claims[0].verdict,
  ).toBe("uncertain");
});

it("checks a short reference even when the correct passage shares no terms", async () => {
  const score = vi.fn(async (premise: string) =>
    premise.startsWith("Bicycles") ? entailment : neutral,
  );
  const result = await evaluateSemantic(
    {
      reference: "Bicycles are prohibited. Tickets are sold upstairs.",
      answer: "Bikes are forbidden.",
    },
    score,
  );
  expect(result.claims[0].verdict).toBe("supported");
  expect(score).toHaveBeenCalledTimes(2);
});

it("carries a shared predicate into a separate hypothesis without changing spans", async () => {
  const answer = "The rental includes a helmet and a lock.";
  const score = vi.fn(async (_premise: string, hypothesis: string) =>
    hypothesis.includes("helmet") ? entailment : neutral,
  );
  const result = await evaluateSemantic(
    {
      reference: "The rental comes with protective headgear.",
      answer,
    },
    score,
  );
  expect(
    result.claims.map(({ text, start, end, verdict }) => [
      text,
      answer.slice(start, end),
      verdict,
    ]),
  ).toEqual([
    [
      "The rental includes a helmet",
      "The rental includes a helmet",
      "supported",
    ],
    ["a lock.", "a lock.", "unsupported"],
  ]);
  expect(score).toHaveBeenCalledWith(
    "The rental comes with protective headgear.",
    "The rental includes a lock.",
  );
});

it.each([
  [
    "The east boiler heats the annex.",
    "The west boiler heats the annex.",
    contradiction,
  ],
  [
    "The vendor delivered the parcel after payment.",
    "Payment happened after the vendor delivered the parcel.",
    entailment,
  ],
  [
    "The renter thanked the owner.",
    "The owner thanked the renter.",
    contradiction,
  ],
  [
    "Some guests signed the waiver.",
    "All guests signed the waiver.",
    contradiction,
  ],
])(
  "does not trust a high score for a changed relationship (%s)",
  async (reference, answer, scores) => {
    const result = await evaluateSemantic(
      { reference, answer },
      async () => scores,
    );
    expect(result.claims[0].verdict).toBe("uncertain");
  },
);

it("keeps the scope of a coordinated permission intact", async () => {
  const answer =
    "Members can borrow a camera and a tripod only after paying a deposit.";
  const result = await evaluateSemantic(
    { reference: "Members can borrow a camera.", answer },
    async () => entailment,
  );
  expect(result.claims).toHaveLength(1);
  expect(result.claims[0]).toMatchObject({
    text: answer,
    verdict: "uncertain",
  });
});

it("investigates temporal wording and verifies it when the claim retains the event", async () => {
  const input = {
    reference: "A bell rings during the rehearsal.",
    answer: "The rehearsal includes a ringing bell.",
  };
  const score = vi.fn().mockResolvedValue(entailment);
  expect((await evaluateSemantic(input, score)).claims[0].verdict).toBe(
    "supported",
  );
  expect(score).toHaveBeenCalledOnce();
  const omission = await evaluateSemantic(
    { ...input, answer: "A bell rings." },
    score,
  );
  expect(omission.claims[0].verdict).toBe("uncertain");
});

it("uses exhaustive neutral readings only for a missing detail about an aligned subject", async () => {
  const reference =
    "Zara lives in Leeds. Zara is 24 years old. Zara is a cheerful person.";
  expect(
    (
      await evaluateSemantic(
        { reference, answer: "Zara is a university student." },
        async () => neutral,
      )
    ).claims[0].verdict,
  ).toBe("unsupported");
  expect(
    (
      await evaluateSemantic(
        { reference, answer: "Rita is a university student." },
        async () => neutral,
      )
    ).claims[0].verdict,
  ).toBe("uncertain");
  expect(
    (
      await evaluateSemantic(
        { reference, answer: "Zara is an engineer." },
        async () => contradiction,
      )
    ).claims[0].verdict,
  ).toBe("uncertain");
});

it.each([
  [
    "Operators may start the lift only after checking the brake and recording the check.",
    "Operators can start the lift without checking the brake as long as they record the check.",
    "contradicted",
  ],
  [
    "Visitors can borrow tools only after showing ID or leaving a deposit.",
    "Visitors can borrow tools without showing ID.",
    "uncertain",
  ],
  [
    "Operators may start the lift only after checking the brake.",
    "Operators can start the crane without checking the brake.",
    "uncertain",
  ],
])(
  "distinguishes a skipped prerequisite from unresolved scope (%s)",
  async (reference, answer, verdict) => {
    const score = vi.fn().mockResolvedValue(entailment);
    const result = await evaluateSemantic({ reference, answer }, score);
    expect(result.claims[0].verdict).toBe(verdict);
    // Keep deterministic contradictions, but let the model inspect ambiguity.
    expect(score).toHaveBeenCalledTimes(verdict === "contradicted" ? 0 : 1);
  },
);

it("scores the source as premise and preserves the original page and offsets", async () => {
  const text = "  The archives close at sunset. ";
  const answer = "The archives shut at sundown.";
  const score = vi.fn().mockResolvedValue(entailment);
  const result = await evaluateSemantic(
    {
      sources: [{ sourceId: "archive", page: 3, text }],
      answer,
    },
    score,
  );
  expect(score).toHaveBeenCalledWith(text.trim(), answer);
  expect(result).toMatchObject({ mode: "semantic", groundedness: 1 });
  expect(result.claims[0]).toMatchObject({
    verdict: "supported",
    verifiedBy: "nli",
    evidence: [
      {
        sourceId: "archive",
        page: 3,
        quote: text.trim(),
        start: 2,
        end: text.length - 1,
      },
    ],
  });
});

it.each([
  [
    "Staff can enter the lab only after completing safety training.",
    "Staff can enter the lab.",
  ],
  [
    "Staff have access to the workshop. Safety clearance is required.",
    "Employees are permitted to use the workshop.",
  ],
  [
    "Under the museum policy:\nVisitors can use the studio.\nFor members only.",
    "Visitors are allowed to use the studio.",
  ],
  ["The locker hire costs forty pounds.", "Locker rental costs twenty pounds."],
  [
    "Members receive a 30 day refund window.",
    "Returns are allowed within 30 days.",
  ],
  [
    "The length of a tour is at most 30 minutes.",
    "The tour lasts at least 30 minutes.",
  ],
])(
  "withholds approval for risky source or claim wording (%s)",
  async (reference, answer) => {
    const score = vi.fn().mockResolvedValue(entailment);
    const result = await evaluateSemantic({ reference, answer }, score);
    expect(result.claims[0].verdict).toBe("uncertain");
    // Scope and quantity checks veto acceptance after the model investigates.
    expect(score).toHaveBeenCalled();
  },
);

it("runs NLI on aligned negation without letting entailment override it", async () => {
  const input = {
    reference: "Archive access is not available on holidays.",
    answer: "Visitors can use the archive on holidays.",
  };
  const score = vi
    .fn()
    .mockResolvedValueOnce(entailment)
    .mockResolvedValueOnce(contradiction);
  expect((await evaluateSemantic(input, score)).claims[0].verdict).toBe(
    "uncertain",
  );
  expect((await evaluateSemantic(input, score)).claims[0].verdict).toBe(
    "contradicted",
  );
  expect(score).toHaveBeenCalledTimes(2);
});

it("splits independent clauses, preserves offsets, and does not treat schedules as completed events", async () => {
  const answer =
    "The north exit is blocked, and the lifts were inspected successfully this morning.";
  const score = vi.fn(async (premise: string) =>
    premise === "The north exit is clear." ? contradiction : neutral,
  );
  const result = await evaluateSemantic(
    {
      reference:
        "The north exit is clear. The south exit is blocked. Lift inspections are scheduled for Friday.",
      answer,
    },
    score,
  );
  expect(result.claims.map(({ verdict }) => verdict)).toEqual([
    "contradicted",
    "unsupported",
  ]);
  expect(score).toHaveBeenCalledWith(
    "The north exit is clear.",
    "The north exit is blocked",
  );
  expect(score.mock.calls.map(([premise]) => premise)).toEqual([
    "The north exit is clear.",
    "Lift inspections are scheduled for Friday.",
  ]);
  for (const { start, end, text } of result.claims)
    expect(answer.slice(start, end)).toBe(text);
});

it("preserves reliable Quick numerical contradictions", async () => {
  const input = {
    reference: "The booking deposit is 30 USD.",
    answer: "The booking deposit is 40 USD.",
  };
  const score = vi.fn().mockResolvedValue(entailment);
  const result = await evaluateSemantic(input, score);
  expect(result.claims[0]).toEqual(evaluate(input).claims[0]);
  expect(result.claims[0].verdict).toBe("contradicted");
  expect(score).not.toHaveBeenCalled();
});

it("checks a narrow Quick unsupported verdict when semantic evidence is available", async () => {
  const input = {
    reference: "Customers receive a 30 day refund window.",
    answer: "Returns are allowed within 30 days.",
  };
  expect(evaluate(input).claims[0].verdict).toBe("unsupported");
  const score = vi.fn().mockResolvedValue(entailment);
  const result = await evaluateSemantic(input, score);
  expect(score).toHaveBeenCalledOnce();
  expect(result.claims[0].verifiedBy).toBe("nli");
});

it("does not infer missing support from a neutral prediction", async () => {
  const input = {
    reference: "Customers receive a 30 day refund window.",
    answer: "Returns are allowed within 30 days.",
  };
  expect(evaluate(input).claims[0].verdict).toBe("unsupported");
  const result = await evaluateSemantic(input, async () => neutral);
  expect(result.claims[0]).toMatchObject({
    verdict: "uncertain",
    verifiedBy: "nli",
  });
});

it("counts bounded comparisons and retains distinct provenance for opposing sources", async () => {
  const score = vi
    .fn()
    .mockResolvedValueOnce(entailment)
    .mockResolvedValueOnce(contradiction);
  const result = await evaluateSemantic(
    {
      sources: [
        { sourceId: "guide", page: 1, text: "Pilots use the west entrance." },
        {
          sourceId: "duplicate",
          page: 5,
          text: "Pilots use the west entrance.",
        },
        { sourceId: "policy", page: 2, text: "Pilots use the east entrance." },
      ],
      answer: "Pilots enter through the west door.",
    },
    score,
  );
  const [claim] = result.claims;
  expect(claim.verdict).toBe("uncertain");
  expect(score).toHaveBeenCalledTimes(2);
  expect(claim.evidence).toMatchObject([
    { sourceId: "duplicate", page: 5, start: 0, end: 29 },
    { sourceId: "policy", page: 2, start: 0, end: 29 },
  ]);
});

it("abstains on neutral, opposing scores, or an oversized required context", async () => {
  const input = {
    reference: "The shop opens on Fridays. The shop closes on Fridays.",
    answer: "The shop trades on Fridays.",
  };
  for (const scores of [
    [neutral, neutral],
    [entailment, contradiction],
    [entailment, null],
  ]) {
    const score = vi.fn();
    scores.forEach((value) => score.mockResolvedValueOnce(value));
    const result = await evaluateSemantic(input, score);
    expect(result.claims[0].verdict).toBe("uncertain");
  }
});

it("treats a qualification on the next PDF page and duplicate evidence safely", async () => {
  const text = "Visitors may enter the archive.";
  const result = await evaluateSemantic(
    {
      sources: [
        { sourceId: "a", page: 1, text },
        { sourceId: "a", page: 2, text: "Only with a staff escort." },
        { sourceId: "b", page: 1, text },
      ],
      answer: "Archive admission is open to visitors.",
    },
    async () => entailment,
  );
  expect(result.claims[0].verdict).toBe("uncertain");
  for (const evidence of result.claims[0].evidence) {
    expect(["a", "b"]).toContain(evidence.sourceId);
  }
});
