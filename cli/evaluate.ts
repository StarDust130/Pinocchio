import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { parseArgs } from "node:util";
import { evaluate, INPUT_LIMITS } from "../src/engine/index.ts";

function readText(path: string, field: keyof typeof INPUT_LIMITS): string {
  // UTF-8 takes at most three bytes per UTF-16 code unit. The engine checks the
  // exact character count after decoding.
  const maxBytes = INPUT_LIMITS[field] * 3;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile())
      throw new Error(`The ${field} must be a regular text file.`);
    const tooLarge = `The ${field} exceeds the ${INPUT_LIMITS[field]} character limit.`;
    if (stat.size > maxBytes) throw new Error(tooLarge);
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const bytes = readSync(fd, buffer, length, buffer.length - length, null);
      if (bytes === 0) break;
      length += bytes;
    }
    if (length > maxBytes) throw new Error(tooLarge);
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        buffer.subarray(0, length),
      );
    } catch {
      throw new Error(`The ${field} must be valid UTF-8 text.`);
    }
  } finally {
    closeSync(fd);
  }
}

try {
  const { values } = parseArgs({
    options: { reference: { type: "string" }, answer: { type: "string" } },
  });
  if (!values.reference || !values.answer)
    throw new Error(
      "Usage: npm run evaluate -- --reference policy.txt --answer answer.txt",
    );
  const reference = readText(values.reference, "reference");
  const answer = readText(values.answer, "answer");
  console.log(JSON.stringify(evaluate({ reference, answer }), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Evaluation failed");
  process.exitCode = 1;
}
