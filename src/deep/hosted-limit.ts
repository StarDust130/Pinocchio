export const HOSTED_DAILY_EVALUATIONS = 3;
export const HOSTED_EVALUATION_KEY = "pinocchio-deep-daily-evaluations";

type StorageLike = Pick<Storage, "getItem" | "setItem">;
type Result = "allowed" | "limit" | "storage";

function savedCount(value: unknown, today: string) {
  if (!value || typeof value !== "object") return 0;
  const saved = value as { date?: unknown; count?: unknown };
  return saved.date === today &&
    typeof saved.count === "number" &&
    Number.isSafeInteger(saved.count) &&
    saved.count >= 0
    ? saved.count
    : 0;
}

// Best-effort browser-side friction, not an identity or spending control.
// Clearing storage, changing the clock, another browser, or calling the
// endpoint directly bypasses it. The server keeps its own request limits.
export function recordHostedEvaluation(
  storage: StorageLike | null,
  today = new Date().toISOString().slice(0, 10),
): Result {
  if (!storage) return "storage";
  let raw: string | null;
  try {
    raw = storage.getItem(HOSTED_EVALUATION_KEY);
  } catch {
    return "storage";
  }
  let saved: unknown = null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    // A partial or tampered entry is best effort and can start over.
  }
  const count = savedCount(saved, today);
  if (count >= HOSTED_DAILY_EVALUATIONS) return "limit";
  try {
    storage.setItem(
      HOSTED_EVALUATION_KEY,
      JSON.stringify({ date: today, count: count + 1 }),
    );
    return "allowed";
  } catch {
    return "storage";
  }
}
