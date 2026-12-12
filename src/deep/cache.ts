import Dexie, { type Table } from "dexie";
import type { PreparedIndex } from "./retrieval";

type Entry = { key: string; touched: number; bytes: number; index: PreparedIndex };
const db = new Dexie("pinocchio-deep-index-v1") as Dexie & { indexes: Table<Entry, string> };
db.version(1).stores({ indexes: "key,touched" });

export async function readIndex(key: string) {
  return db.transaction("rw", db.indexes, async () => {
    const entry = await db.indexes.get(key);
    if (entry) await db.indexes.update(key, { touched: Date.now() });
    return entry?.index;
  });
}

export async function saveIndex(key: string, index: PreparedIndex, protectedKeys: Set<string>) {
  const bytes = (index.vectors?.byteLength ?? 0) + index.chunks.reduce(
    (total, { evidence, terms }) => total + evidence.quote.length * 2 + terms.size * 64 + 380, 0);
  if (bytes > 8 * 1024 * 1024) return;
  await db.transaction("rw", db.indexes, async () => {
    await db.indexes.put({ key, index, touched: Date.now(), bytes });
    const entries = await db.indexes.orderBy("touched").toArray();
    let size = entries.reduce((total, entry) => total + entry.bytes, 0);
    let count = entries.length;
    for (const entry of entries) {
      if (count <= 12 && size <= 24 * 1024 * 1024) break;
      if (protectedKeys.has(entry.key) && entry.key !== key) continue;
      await db.indexes.delete(entry.key);
      size -= entry.bytes;
      count--;
    }
  });
}

export async function clearDeepCache() {
  await db.indexes.clear();
}
