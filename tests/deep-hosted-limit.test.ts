import { describe, expect, it } from "vitest";
import {
  HOSTED_DAILY_EVALUATIONS,
  HOSTED_EVALUATION_KEY,
  recordHostedEvaluation,
} from "../src/deep/hosted-limit";

function memoryStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(HOSTED_EVALUATION_KEY, initial);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("hosted Deep browser limit", () => {
  it("allows three evaluations per UTC day and blocks the fourth", () => {
    const storage = memoryStorage();
    for (let attempt = 1; attempt <= HOSTED_DAILY_EVALUATIONS; attempt++)
      expect(recordHostedEvaluation(storage, "2026-12-13")).toBe("allowed");
    expect(recordHostedEvaluation(storage, "2026-12-13")).toBe("limit");
    expect(JSON.parse(storage.values.get(HOSTED_EVALUATION_KEY)!)).toEqual({
      date: "2026-12-13",
      count: 3,
    });
  });

  it("resets the count on the next UTC day and ignores malformed state", () => {
    const storage = memoryStorage(
      JSON.stringify({ date: "2026-12-12", count: 3 }),
    );
    expect(recordHostedEvaluation(storage, "2026-12-13")).toBe("allowed");
    expect(JSON.parse(storage.values.get(HOSTED_EVALUATION_KEY)!)).toEqual({
      date: "2026-12-13",
      count: 1,
    });

    const malformed = memoryStorage('{"date":');
    expect(recordHostedEvaluation(malformed, "2026-12-13")).toBe("allowed");
  });

  it("fails closed when storage is unavailable", () => {
    expect(recordHostedEvaluation(null, "2026-12-13")).toBe("storage");
    expect(
      recordHostedEvaluation(
        {
          getItem: () => {
            throw new Error("blocked");
          },
          setItem: () => {},
        },
        "2026-12-13",
      ),
    ).toBe("storage");
    expect(
      recordHostedEvaluation(
        {
          getItem: () => null,
          setItem: () => {
            throw new Error("full");
          },
        },
        "2026-12-13",
      ),
    ).toBe("storage");
  });
});
