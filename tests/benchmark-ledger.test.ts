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
it("survives restart, limits starts, and reserves both providers plus retries against one hard budget", () => {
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
  expect(() => first.start(crypto.randomUUID(), settings, false)).toThrow(
    /starts/,
  );
  first.start(crypto.randomUUID(), { ...settings, sample: true }, false);
  const call = crypto.randomUUID();
  first.reserve(id, call, "gateway", true);
  expect(() => again.reserve(id, call, "gateway", true)).toThrow(/Duplicate/);
  again.reserve(id, call, "gateway", false);
  first.reserve(id, crypto.randomUUID(), "cloudflare", true);
  expect(() => first.reserve(id, crypto.randomUUID(), "gateway", true)).toThrow(
    /exhausted/,
  );
  expect(again.remaining()).toEqual({
    full: 0,
    sample: 5,
    gateway: 46,
    cloudflare: 111,
  });
  again.defer(30);
  expect(() => first.start(id, settings, true)).toThrow(/cooling/);
});
