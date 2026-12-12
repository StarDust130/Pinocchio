import { expect, it, vi } from "vitest";
import {
  importDocuments,
  referenceSources,
  textLength,
} from "../src/lib/documents";
import { mascotState } from "../src/components/notebook/mascot";
import { evaluate } from "../src/engine/index.ts";

const signal = () => new AbortController().signal;

it("keeps UTF-8 text, files, and pasted notes in separate address spaces", async () => {
  const text = "\ufeff🌿 The fee is EUR 10.\r\n";
  const files = ["first.txt", "second.txt"].map(
    (name) => new File([text], name),
  );
  const events = vi.fn();
  const documents = await importDocuments(
    files,
    [],
    "Manual note",
    signal(),
    events,
  );
  const sources = referenceSources("Manual note", documents);
  expect(new Set(sources.map(({ sourceId }) => sourceId)).size).toBe(3);
  expect(sources.map((source) => source.text)).toEqual([
    "Manual note",
    text,
    text,
  ]);
  expect(textLength(sources)).toBe("Manual note".length + text.length * 2);
  expect(events.mock.calls.map(([{ name }]) => name)).toEqual([
    "first.txt",
    "second.txt",
  ]);
});

it.each([
  [new File([], "empty.txt"), "is empty"],
  [new File([" \n "], "blank.txt"), "contains no text"],
  [new File([new Uint8Array([0xff])], "invalid.txt"), "valid UTF-8"],
  [new File(["text"], "policy.docx"), "TXT or PDF"],
  [new File(["x".repeat(50_001)], "long.txt"), "50,000 characters"],
  [new File([new Uint8Array(10 * 1024 ** 2 + 1)], "big.pdf"), "exceeds 10 MB"],
])("rejects invalid files with specific errors", async (file, message) => {
  await expect(
    importDocuments([file], [], "", signal(), vi.fn()),
  ).rejects.toThrow(message);
});

it("cannot publish a file cancelled while it is being read", async () => {
  const controller = new AbortController();
  const file = new File(["A policy"], "terms.txt");
  const result = importDocuments([file], [], "", controller.signal, () =>
    controller.abort(),
  );
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

it("reserves the growing nose for an actual contradiction", () => {
  const reference = "Returns are allowed within 30 days.";
  expect(
    mascotState(
      false,
      false,
      false,
      evaluate({ reference, answer: "Can I buy a hat?" }),
    ),
  ).toBe("empty");
  expect(
    mascotState(
      false,
      false,
      false,
      evaluate({ reference, answer: "Returns are allowed within 10 days." }),
    ),
  ).toBe("uncertain");
  expect(
    mascotState(
      false,
      false,
      false,
      evaluate({ reference, answer: "Customers receive free maps." }),
    ),
  ).toBe("missing-proof");
  expect(
    mascotState(
      false,
      false,
      false,
      evaluate({ reference, answer: reference }),
    ),
  ).toBe("verified");
  expect(
    mascotState(
      false,
      false,
      false,
      evaluate({ reference, answer: "Returns are allowed within 60 days." }),
    ),
  ).toBe("contradiction");
  expect(mascotState(true, true, true)).toBe("thinking");
  expect(mascotState(false, true, false)).toBe("error");
});
