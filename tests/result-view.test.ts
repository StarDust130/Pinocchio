import { expect, it } from "vitest";
import { evaluate } from "../src/engine/index.ts";
import { noseScale } from "../src/components/notebook/mascot";
import {
  claimExcerpts,
  evidenceKind,
  orderClaims,
  resultSummary,
} from "../src/components/notebook/result-view";

const reference = "Returns are allowed within 30 days.";
const match = reference;
const conflict = "Returns are allowed within 60 days.";
const missing = "Customers receive free maps.";
const uncertain = "Returns are allowed within 10 days.";
const question = "Can I borrow a bike?";
const run = (answer: string) => evaluate({ reference, answer });

it("gates proof and context on the claim verdict, judgment status and original source", () => {
  const claim = run(match).claims[0];
  const sources = [{ sourceId: "reference", text: reference }];
  expect(evidenceKind(claim)).toBe("proof");
  expect(claimExcerpts(claim, sources)).toEqual(claim.evidence);
  expect(claimExcerpts(claim, [{ sourceId: "reference", text: conflict }])).toEqual([]);
  expect(evidenceKind({ ...claim, verdict: "uncertain" })).toBe("context");
  expect(claimExcerpts({ ...claim, verdict: "unsupported" }, sources)).toEqual([]);
  expect(claimExcerpts({
    ...claim, ruleId: undefined, verifiedBy: "judge", id: "claim:0", unresolved: true,
  }, sources)).toEqual([]);
});

it.each([
  [match, "Everything matches."],
  [conflict, "This answer conflicts with the source."],
  [`${match} ${missing} ${conflict}`, "Not everything matches."],
  [missing, "Couldn’t find supporting evidence."],
  [uncertain, "More checking is needed."],
  [question, "No factual claims found."],
])("uses actual verdicts to summarize %s", (answer, heading) => {
  expect(resultSummary(run(answer)).heading).toBe(heading);
});

it("prioritizes claims needing attention and preserves IDs, order and offsets", () => {
  const answer = [
    match,
    uncertain,
    missing,
    conflict,
    "Returns are allowed within 80 days.",
  ].join(" ");
  const report = run(answer);
  const ordered = orderClaims(report.claims);
  expect(ordered.map(({ index }) => index)).toEqual([3, 4, 2, 1, 0]);
  for (const { claim, index } of ordered) {
    expect(report.claims[index]).toBe(claim);
    expect(answer.slice(claim.start, claim.end)).toBe(claim.text);
  }
});

it("scales the nose by contradicted claims and keeps it short on all other outcomes", () => {
  const normal = noseScale();
  for (const answer of [match, missing, uncertain, question]) {
    expect(noseScale(run(answer))).toBe(normal);
  }
  expect(noseScale(run(conflict))).toBe(1);
  expect(
    noseScale(run(`${match} ${missing} ${uncertain} ${conflict}`)),
  ).toBeCloseTo(normal + (1 - normal) / 4);
  expect(noseScale(run(`${conflict} ${missing}`))).toBeCloseTo(
    normal + (1 - normal) / 2,
  );
});
