import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { benchmarkLedger } from "../src/server/benchmark-ledger";
const settings = {
  caseIds: ["id"],
  tracks: ["atomic"],
  signature: "test",
  sample: false,
  gateway: 4,
  cloudflare: 1,
  remainingCents: 5,
  concurrency: 2,
};
it("allows unlimited starts across restarts and honors run budgets and provider cooldowns", () => {
  const path = mkdtempSync(join(tmpdir(), "pinocchio-"));
  const first = benchmarkLedger(path);
  const id = crypto.randomUUID();
  first.start(id, settings, false);
  const again = benchmarkLedger(path);
  expect(() => again.start(id, settings, false)).toThrow(/already/);
  again.start(id, settings, true);
  expect(() =>
    again.start(id, { ...settings, signature: "changed" }, true),
  ).toThrow(/changed/);
  again.start(crypto.randomUUID(), settings, false);
  again.start(crypto.randomUUID(), settings, false);
  for (let i = 0; i < 13; i++) {
    const run = crypto.randomUUID();
    first.start(run, { ...settings, sample: i % 2 === 0, remainingCents: 8 }, false);
    for (let call = 0; call < 4; call++)
      first.reserve(run, crypto.randomUUID(), "gateway", true);
  }
  const call = crypto.randomUUID();
  first.reserve(id, call, "gateway", true);
  expect(() => again.reserve(id, call, "gateway", true)).toThrow(/Duplicate/);
  again.reserve(id, call, "gateway", false);
  first.reserve(id, crypto.randomUUID(), "cloudflare", true);
  expect(() => first.reserve(id, crypto.randomUUID(), "gateway", true)).toThrow(
    /exhausted/,
  );
  again.defer(30);
  expect(() => first.start(id, settings, true)).toThrow(/cooling/);
});
