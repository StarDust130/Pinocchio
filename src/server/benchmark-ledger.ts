import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { providerCaps, reserveCents } from "../benchmark/budget";

export class BudgetError extends Error {
  constructor(
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

const counter = z.number().int().nonnegative();
const record = z.strictObject({
  caseIds: z.array(z.string()),
  tracks: z.array(z.string()),
  signature: z.string(),
  sample: z.boolean(),
  gateway: counter.max(48),
  cloudflare: counter.max(112),
  remainingCents: counter.max(208),
  concurrency: counter.min(1).max(2),
  requests: z.array(z.uuid()).max(160),
});
const schema = z.object({
  runs: z.record(z.uuid(), record),
  until: counter,
});
type State = z.infer<typeof schema>;
type Provider = keyof typeof providerCaps;
type Start = Omit<z.infer<typeof record>, "requests">;

// Lock covers the synchronous read/check/write transaction across dev workers.
// A crash while locked fails closed. Never recreate a malformed ledger.
export function benchmarkLedger(directory = ".pinocchio") {
  const file = join(directory, "benchmark.json");
  function read(): State {
    if (existsSync(file)) {
      return schema.parse(JSON.parse(readFileSync(file, "utf8")));
    }
    return { runs: {}, until: 0 };
  }
  function update(action: (state: State) => void) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const lock = file + ".lock";
    try {
      mkdirSync(lock);
    } catch {
      throw new BudgetError(
        "Local quota ledger is locked. Check the development server.",
        2,
      );
    }
    try {
      const state = read();
      action(state);
      writeFileSync(file + ".tmp", JSON.stringify(schema.parse(state)), {
        mode: 0o600,
        flush: true,
      });
      renameSync(file + ".tmp", file);
    } finally {
      rmdirSync(lock);
    }
  }
  function cooldown(state: State) {
    if (Date.now() < state.until)
      throw new BudgetError(
        "Deep is cooling down. Resume after the indicated wait.",
        Math.ceil((state.until - Date.now()) / 1000),
      );
  }
  function get(state: State, id: string) {
    const run = z.uuid().safeParse(id).success && state.runs[id];
    if (!run)
      throw new BudgetError(
        "This Deep run is unknown. Authorize a new run.",
      );
    return run;
  }
  return {
    checkCooldown: () => cooldown(read()),
    start(id: string, settings: Start, resume: boolean) {
      update((state) => {
        cooldown(state);
        if (resume) {
          if (get(state, id).signature !== settings.signature)
            throw new BudgetError("Deep checkpoint settings changed.");
          return;
        }
        if (state.runs[id]) throw new BudgetError("Deep run already started.");
        state.runs[id] = { ...settings, requests: [] };
      });
    },
    selection: (id: string) => get(read(), id),
    concurrency: (id: string) => get(read(), id).concurrency,
    defer(seconds: number) {
      update((state) => {
        state.until = Math.max(state.until, Date.now() + seconds * 1000);
      });
    },
    reserve(id: string, requestId: string, provider: Provider, first: boolean) {
      update((state) => {
        const run = get(state, id);
        cooldown(state);
        if (first && run.requests.includes(requestId))
          throw new BudgetError("Duplicate Deep request.");
        if (
          run.remainingCents < reserveCents[provider] ||
          run[provider] <= 0
        )
          throw new BudgetError(
            "Deep run budget exhausted. Check usage before starting again.",
          );
        if (first) run.requests.push(requestId);
        run[provider]--;
        run.remainingCents -= reserveCents[provider];
      });
    },
  };
}
