import type { SourceText } from "../engine/types";
import { prepareChunks, rankEvidenceOffers, type PreparedIndex } from "./retrieval";

export type DeepWork =
  | { type: "prepare"; sources: readonly SourceText[] }
  | { type: "search"; indexes: PreparedIndex[]; queries: string[]; lexicalQueries?: string[]; vectors?: Float32Array };

self.onmessage = ({ data }: MessageEvent<DeepWork>) => {
  try {
    const result = data.type === "prepare" ? prepareChunks(data.sources) :
      rankEvidenceOffers(data.indexes, data.queries, data.vectors, data.lexicalQueries);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Document preparation failed." });
  }
};
