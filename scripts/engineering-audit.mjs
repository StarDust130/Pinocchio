// Local audit only. Point at the pinned model directory containing config.json and onnx/.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
} from "@huggingface/transformers";

const [modelPath, suite = "development", enginePath = "src/engine"] =
  process.argv.slice(2);
if (!modelPath) throw new Error("Pass the pinned local Q8 model directory.");
const engine = (file) => import(pathToFileURL(resolve(enginePath, file)).href);
const { evaluate } = await engine("evaluate.ts");
const { evaluateSemantic } = await engine("semantic.ts");
const { passages } = await engine("text.ts");
const fixture = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const cases =
  suite === "validation"
    ? fixture("../datasets/semantic-validation.json").map(
        ({ reference, answer, verdict }, index) => [
          `validation-${index + 1}`,
          reference,
          answer,
          [[answer, verdict, passages(reference).map((_, i) => i)]],
        ],
      )
    : suite === "fresh"
      ? fixture("../datasets/engineering-audit-fresh.json")
      : fixture("../datasets/engineering-audit.json")[suite];
const options = { local_files_only: true };
const tokenizer = await AutoTokenizer.from_pretrained(modelPath, options);
const model = await AutoModelForSequenceClassification.from_pretrained(
  modelPath,
  {
    ...options,
    device: "cpu",
    dtype: "q8",
    session_options: { intraOpNumThreads: 1 },
  },
);
const labels = model.config.id2label;

async function score(premise, hypothesis) {
  const inputs = tokenizer(premise, {
    text_pair: hypothesis,
    truncation: false,
  });
  try {
    if (inputs.input_ids.size > 512) return null;
    const { logits } = await model(inputs);
    try {
      const values = [...logits.data];
      const weights = values.map((value) =>
        Math.exp(value - Math.max(...values)),
      );
      const sum = weights.reduce((a, b) => a + b, 0);
      return Object.fromEntries(
        weights.map((weight, index) => [
          labels[index].toLowerCase(),
          weight / sum,
        ]),
      );
    } finally {
      logits.dispose();
    }
  } finally {
    for (const input of Object.values(inputs)) input.dispose();
  }
}

const makeStats = () => ({
  total: 0,
  extracted: 0,
  extra: 0,
  correct: 0,
  falseApprovals: 0,
  falseContradictions: 0,
  missedContradictions: 0,
  abstentions: 0,
  excessAbstentions: 0,
  evidenceHits: 0,
  evidenceTotal: 0,
  times: [],
});
const stats = {
  quick: makeStats(),
  semantic: makeStats(),
  quickAtomic: makeStats(),
  semanticAtomic: makeStats(),
};
let rawCorrect = 0,
  rawTotal = 0,
  retrieved = 0,
  retrievalTotal = 0;
const label = {
  supported: "entailment",
  contradicted: "contradiction",
  unsupported: "neutral",
};
const key = (text) => text.replace(/\.$/u, "");
async function run(mode, input) {
  const start = performance.now();
  const result = mode.startsWith("quick")
    ? evaluate(input)
    : await evaluateSemantic(input, score);
  stats[mode].times.push(performance.now() - start);
  for (const claim of result.claims) {
    if (input.answer.slice(claim.start, claim.end) !== claim.text)
      throw new Error("Claim offsets");
    for (const item of [
      ...claim.evidence,
      ...(claim.assessments ?? []).flatMap((pair) => pair.evidence),
    ]) {
      if (input.reference.slice(item.start, item.end) !== item.quote)
        throw new Error("Evidence offsets");
    }
  }
  return result.claims;
}
function count(mode, claim, expected) {
  const stat = stats[mode];
  stat.total++;
  stat.extracted += Number(Boolean(claim));
  stat.correct += Number(claim?.verdict === expected);
  stat.falseApprovals += Number(
    claim?.verdict === "supported" && expected !== "supported",
  );
  stat.falseContradictions += Number(
    claim?.verdict === "contradicted" && expected !== "contradicted",
  );
  stat.missedContradictions += Number(
    expected === "contradicted" && claim?.verdict !== expected,
  );
  stat.abstentions += Number(claim?.verdict === "uncertain");
  stat.excessAbstentions += Number(
    claim?.verdict === "uncertain" && expected !== "uncertain",
  );
}
try {
  for (const [id, reference, answer, gold] of cases) {
    const spans = passages(reference);
    const quick = await run("quick", { reference, answer });
    const semantic = await run("semantic", { reference, answer });
    for (const [mode, claims] of [
      ["quick", quick],
      ["semantic", semantic],
    ]) {
      stats[mode].extra += claims.filter(
        (claim) => !gold.some(([text]) => key(text) === key(claim.text)),
      ).length;
    }
    for (const [text, expected, evidence, hypothesis = text] of gold) {
      const input = { reference, answer: hypothesis };
      const q = quick.find((claim) => key(claim.text) === key(text));
      const s = semantic.find((claim) => key(claim.text) === key(text));
      const [qa] = await run("quickAtomic", input);
      const [sa] = await run("semanticAtomic", input);
      for (const [mode, claim] of [
        ["quick", q],
        ["semantic", s],
        ["quickAtomic", qa],
        ["semanticAtomic", sa],
      ])
        count(mode, claim, expected);
      if (expected === "supported" || expected === "contradicted") {
        for (const [mode, claim] of [
          ["quick", q],
          ["semantic", s],
          ["quickAtomic", qa],
          ["semanticAtomic", sa],
        ]) {
          const comparisons = claim?.assessments?.map(
            (pair) => pair.evidence,
          ) ?? [claim?.evidence ?? []];
          stats[mode].evidenceTotal++;
          stats[mode].evidenceHits += Number(
            comparisons.some((items) =>
              evidence.every((index) =>
                items.some((item) => item.quote === spans[index].text),
              ),
            ),
          );
        }
      }
      const oracle = evidence.map((index) => spans[index].text).join("\n");
      const raw = await score(oracle, hypothesis);
      if (raw && label[expected]) {
        rawTotal++;
        rawCorrect += Number(
          raw[label[expected]] === Math.max(...Object.values(raw)),
        );
      }
      if (sa?.assessments && ["supported", "contradicted"].includes(expected)) {
        retrievalTotal++;
        retrieved += Number(
          sa.assessments.some((pair) =>
            evidence.every((index) =>
              pair.evidence.some(({ quote }) => quote === spans[index].text),
            ),
          ),
        );
      }
      console.log(
        JSON.stringify({
          id,
          text,
          expected,
          raw,
          quick: q?.verdict,
          semantic: s?.verdict,
          quickAtomic: qa?.verdict,
          semanticAtomic: sa?.verdict,
          reason: sa?.reason,
          compared: sa?.assessments?.map(({ evidence, scores }) => [
            evidence.map(({ quote }) => quote),
            scores,
          ]),
        }),
      );
    }
  }
  for (const { times } of Object.values(stats)) times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      suite,
      rawCorrect,
      rawTotal,
      retrieved,
      retrievalTotal,
      modes: Object.fromEntries(
        Object.entries(stats).map(([mode, { times, ...counts }]) => [
          mode,
          {
            ...counts,
            medianMs: times[Math.floor(times.length / 2)],
            p95Ms: times[Math.ceil(times.length * 0.95) - 1],
          },
        ]),
      ),
    }),
  );
} finally {
  await model.dispose();
}
