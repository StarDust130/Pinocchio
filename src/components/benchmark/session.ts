import { useState, useSyncExternalStore } from "react";
import { isReport } from "@/benchmark/insights";
import type { BenchmarkReport } from "@/benchmark/runner";

const prefix = "pinocchio.lab.";
export const storageWarning =
  "Session storage is unavailable or full. Export JSON before leaving this page.";

function warn() {
  window.dispatchEvent(new Event("lab-storage-error"));
}
export async function restoreReport() {
  try {
    const raw = sessionStorage.getItem(prefix + "report");
    if (!raw) return;
    const report: unknown = JSON.parse(raw);
    if (isReport(report)) return report;
    throw new Error();
  } catch {
    warn();
  }
}
export function saveReport(report?: BenchmarkReport) {
  try {
    if (report)
      sessionStorage.setItem(prefix + "report", JSON.stringify(report));
    else sessionStorage.removeItem(prefix + "report");
  } catch {
    warn();
  }
}
// SSR always starts with the default. Read the tab's value after hydration.
// Controls own subsequent changes, even when storage is unavailable.
const subscribe = () => () => {};
function readPreference(key: string) {
  try {
    return sessionStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}
export function usePreference<T extends string>(
  key: string,
  fallback: T,
  choices?: readonly string[],
) {
  const [value, setValue] = useState<T>();
  const saved = useSyncExternalStore(
    subscribe,
    () => readPreference(key),
    () => null,
  );
  const initial =
    saved !== null && (!choices || choices.includes(saved))
      ? (saved as T)
      : fallback;
  return [
    value ?? initial,
    (next: T) => {
      setValue(next);
      try {
        sessionStorage.setItem(prefix + key, next);
      } catch {
        warn();
      }
    },
  ] as const;
}
export function clearSession() {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  } catch {
    warn();
  }
}
