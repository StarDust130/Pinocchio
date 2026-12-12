import Dexie, { type Table } from "dexie";
import { DEEP_STORAGE_PREFERENCE } from "./contracts";
import { indexInput, type PreparedIndex } from "./retrieval";

type Entry = { key: string; touched: number; bytes: number; index: PreparedIndex; digest: string };
const db = new Dexie("pinocchio-deep-index-v1") as Dexie & {
  indexes: Table<Entry, string>;
  settings: Table<{ key: string; value: string }, string>;
};
db.version(1).stores({ indexes: "key,touched" });
db.version(2).stores({ settings: "key" });

export async function cacheGeneration() {
  return (await db.settings.get("generation"))?.value ?? "";
}

async function digest(index: PreparedIndex) {
  const text = new TextEncoder().encode(indexInput(index.chunks));
  const vectors = index.vectors;
  const bytes = new Uint8Array(text.length + (vectors?.byteLength ?? 0));
  bytes.set(text);
  if (vectors) bytes.set(new Uint8Array(vectors.buffer, vectors.byteOffset, vectors.byteLength), text.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readIndex(key: string) {
  const entry = await db.transaction("rw", db.indexes, async () => {
    const entry = await db.indexes.get(key);
    if (entry) await db.indexes.update(key, { touched: Date.now() });
    return entry;
  });
  if (entry?.digest && entry.digest === await digest(entry.index)) return entry.index;
}

export async function saveIndex(key: string, index: PreparedIndex, protectedKeys: Set<string>, generation: string, signal: AbortSignal) {
  const bytes = (index.vectors?.byteLength ?? 0) + index.chunks.reduce(
    (total, { evidence, terms }) => total + evidence.quote.length * 2 + terms.size * 64 + 380, 0);
  if (bytes > 8 * 1024 * 1024) return;
  const checksum = await digest(index);
  await db.transaction("rw", [db.indexes, db.settings], async () => {
    if (signal.aborted || generation !== await cacheGeneration() || signal.aborted ||
      localStorage.getItem(DEEP_STORAGE_PREFERENCE) !== "true") return;
    await db.indexes.put({ key, index, touched: Date.now(), bytes, digest: checksum });
    const entries = (await db.indexes.orderBy("touched").toArray()).sort((a, b) =>
      Number(protectedKeys.has(a.key)) - Number(protectedKeys.has(b.key)));
    let size = entries.reduce((total, entry) => total + entry.bytes, 0);
    let count = entries.length;
    for (const entry of entries) {
      if (count <= 12 && size <= 24 * 1024 * 1024) break;
      await db.indexes.delete(entry.key);
      size -= entry.bytes;
      count--;
    }
  });
}

export async function invalidateDeepCache(clear = false) {
  await db.transaction("rw", [db.indexes, db.settings], async () => {
    await db.settings.put({ key: "generation", value: crypto.randomUUID() });
    if (clear) await db.indexes.clear();
  });
}

export const clearDeepCache = () => invalidateDeepCache(true);
