import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { evaluate } from "../src/engine/index.ts";
try {
  const { values } = parseArgs({ options: { reference: { type: "string" }, answer: { type: "string" } } });
  if (!values.reference || !values.answer) throw new Error("Usage: npm run evaluate -- --reference policy.txt --answer answer.txt");
  console.log(JSON.stringify(evaluate({ reference: readFileSync(values.reference, "utf8"), answer: readFileSync(values.answer, "utf8") }), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Evaluation failed");
  process.exitCode = 1;
}
