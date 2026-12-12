import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evidenceRange } from "../src/deep/contracts";
import { judgmentRequest, statements, summarizeJudgment, type JudgeInput } from "../src/deep/judge";

const artifact = JSON.parse(readFileSync("public/deep/software-training-manual.index.json", "utf8"));
const challenge = JSON.parse(readFileSync("public/deep/software-training-manual.challenges.json", "utf8"))
  .find(({ id }: { id: string }) => id === "academy-invited");
const text: string = artifact.pageData[4].text;
const start = text.indexOf("An invitation expires after 72 hours.");
const source = { sourceId: "academy", page: 5, text };
const evidence = evidenceRange(source, start, text.indexOf("Do not instruct", start));
const input: JudgeInput = { answer: challenge.answer, coverage: "retrieved", evidence: [evidence] };
const first = { id: "s1", verdict: "supported", reason: "An invitation expires after 72 hours.", evidenceIds: ["e1"] };

describe("Deep statement accountability", () => {
  it.each([
    ["Staff may export files.", "Staff may not export files."],
    ["Staff may export files.", "Staff may export files only with approval."],
    ["Staff may export files only with approval.", "Staff may export files only with a receipt."],
    ["Staff may export files.", "Staff may export files except during an audit."],
    ["Coastal staff may export files.", "Inland staff may export files."],
    ["An administrator signs before a reviewer approves.", "An administrator signs after a reviewer approves."],
  ])("rejects false supported output for %s", (answer, text) => {
    const evidence = evidenceRange({ sourceId: "rules", text }, 0, text.length);
    const result = summarizeJudgment({ answer, evidence: [evidence], coverage: "full" }, { claims: [first] }, []);
    expect(result.claims[0].verdict).toBe("uncertain");
  });

  it("matches equivalent elapsed durations", () => {
    const text = "An invitation expires after 72 hours.";
    const evidence = evidenceRange({ sourceId: "rules", text }, 0, text.length);
    const result = summarizeJudgment({ answer: "An invitation expires after 3 days.", evidence: [evidence], coverage: "full" }, { claims: [first] }, []);
    expect(result.decision).toBe("accept");
  });
  it("judges independent children separately and rejects a contradiction with retrieved coverage", () => {
    const answer = "Passes cost $50 and lockers cost $10.";
    const text = "Passes cost $50. Lockers cost $20.";
    const evidence = evidenceRange({ sourceId: "rules", text }, 0, text.length);
    const result = summarizeJudgment({ answer, evidence: [evidence], coverage: "retrieved" }, { claims: [
      { ...first, id: "s1.1" },
      { ...first, id: "s1.2", verdict: "contradicted", evidenceIds: ["e2"] },
    ] }, []);
    expect(result.claims.map(({ text, verdict }) => [text, verdict])).toEqual([
      ["Passes cost $50", "supported"], ["lockers cost $10.", "contradicted"],
    ]);
    expect(result.decision).toBe("reject");
    expect(statements("If approved, passes cost $50 and lockers cost $10.")).toHaveLength(1);
  });
  it("keeps the first Academy fact when the second judgment is invalid", () => {
    for (const other of [
      { ...first, id: "s2", text: "Resending makes the old link invalid", start: 5001 },
      { ...first, id: "s2", reason: "x".repeat(321) },
      { ...first, id: "s2", evidenceIds: ["invented"] },
      { ...first, id: "s2", verdict: 123 },
      { ...first, id: "s2", evidenceIds: [] },
      { ...first, id: "s99" },
    ]) {
      const result = summarizeJudgment(input, { claims: [first, other] }, []);
      expect(result.claims.map(({ verdict }) => verdict)).toEqual(["supported", "uncertain"]);
      expect(result.decision).toBe("review");
    }
  });

  it("does not drop a question containing a material assumption", () => {
    const result = summarizeJudgment({ ...input, answer: "An invitation expires after 72 hours. Why is enrollment unlimited?", coverage: "full" }, { claims: [first] }, []);
    expect(result.claims.map(({ verdict }) => verdict)).toEqual(["supported", "uncertain"]);
    expect(result.decision).toBe("review");
  });

  it("retains both page-five facts with exact excerpts and isolates a conflicting duplicate", () => {
    const resend = [...judgmentRequest(input).excerpts].find(([, { evidence }]) =>
      evidence.quote.includes("previous link even if"))!;
    const second = { ...first, id: "s2", evidenceIds: [resend[0]] };
    const clean = summarizeJudgment(input, { claims: [first, second] }, []);
    expect(clean.claims.map(({ verdict }) => verdict)).toEqual(["supported", "supported"]);
    expect(clean.claims[1].evidence).toEqual([resend[1].evidence]);
    expect(clean.claims[1].evidence[0].page).toBe(5);
    expect(clean.decision).toBe("review");
    expect(summarizeJudgment(input, { claims: [first, second, second] }, []).validation.complete).toBe(true);
    const duplicate = summarizeJudgment(input, {
      claims: [first, second, { ...second, verdict: "contradicted" }],
    }, []);
    expect(duplicate.claims.map(({ verdict }) => verdict)).toEqual(["supported", "uncertain"]);
    expect(duplicate.validation).toMatchObject({ complete: false, affected: ["s2"] });
  });

  it("distinguishes missing output and rejects irrelevant or wrong-quantity citations", () => {
    expect(summarizeJudgment(input, null, []).validation.issues).toContain("missing-output");
    for (const quote of ["Expense reimbursements require manager approval.", "An invitation expires after 48 hours."]) {
      const offered = evidenceRange({ sourceId: "unrelated", text: quote }, 0, quote.length);
      const result = summarizeJudgment({ ...input, evidence: [offered] }, { claims: [first] }, []);
      expect(result.claims[0].status).toBe("invalid-citation");
      expect(result.decision).toBe("review");
    }
  });

  it("assigns independent IDs to repeated Unicode statements without rewriting their text", () => {
    const answer = "📦 Cafe\u0301 costs €2.\r\n📦 Cafe\u0301 costs €2.";
    const spans = statements(answer);
    expect(spans.map(({ id }) => id)).toEqual(["s1", "s2"]);
    expect(spans.map(({ start, end }) => answer.slice(start, end))).toEqual(["📦 Cafe\u0301 costs €2.", "📦 Cafe\u0301 costs €2."]);
    expect(spans[1].start).toBe(answer.lastIndexOf("📦"));
  });
});
