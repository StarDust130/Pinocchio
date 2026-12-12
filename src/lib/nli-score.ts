import type {
  AutoTokenizer,
  AutoModelForSequenceClassification,
} from "@huggingface/transformers";
import type { ScorePair } from "../engine/semantic.ts";
import { tokenLimit } from "../engine/semantic-model.ts";

export function nliScorer(
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>,
  model: Awaited<
    ReturnType<typeof AutoModelForSequenceClassification.from_pretrained>
  >,
): ScorePair {
  const { id2label: labels } = model.config as {
    id2label?: Record<number, string>;
  };
  if (
    labels?.[0] !== "contradiction" ||
    labels[1] !== "entailment" ||
    labels[2] !== "neutral"
  )
    throw new Error("Unexpected model label mapping.");
  return async (premise, hypothesis) => {
    const input = tokenizer(premise, {
      text_pair: hypothesis,
      truncation: false,
    });
    try {
      if (input.input_ids.size > tokenLimit) return null;
      const { logits } = await model(input);
      try {
        const [contradiction, entailment, neutral] = Array.from(
          logits.data as Float32Array,
        );
        const max = Math.max(contradiction, entailment, neutral);
        const c = Math.exp(contradiction - max);
        const e = Math.exp(entailment - max);
        const n = Math.exp(neutral - max);
        const sum = c + e + n;
        return {
          contradiction: c / sum,
          entailment: e / sum,
          neutral: n / sum,
        };
      } finally {
        logits.dispose();
      }
    } finally {
      for (const tensor of Object.values(input)) tensor?.dispose();
    }
  };
}
