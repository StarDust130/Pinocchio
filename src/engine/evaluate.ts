import {
  isScopeMarker,
  parsePassage,
  preparePassage,
  verify,
} from "./rules.ts";
import {
  clauses,
  isCompound,
  isNonFactual,
  passages,
  type TextSpan,
} from "./text.ts";
import type {
  ClaimResult,
  EvaluationInput,
  QuickResult,
  RuleClaimResult,
  SourceText,
} from "./types.ts";

export const INPUT_LIMITS = { reference: 50_000, answer: 5_000 } as const;

export function prepareEvaluation(input: EvaluationInput) {
  if (
    !input ||
    typeof input.answer !== "string" ||
    (typeof input.reference !== "string" && !Array.isArray(input.sources))
  ) {
    throw new Error("Reference and answer must be text strings.");
  }
  const sources: readonly SourceText[] = input.sources ?? [
    { sourceId: "reference", text: input.reference },
  ];
  const keys = new Set<string>();
  for (const source of sources) {
    if (
      !source ||
      typeof source.sourceId !== "string" ||
      !source.sourceId.trim() ||
      typeof source.text !== "string" ||
      (source.page !== undefined &&
        (!Number.isSafeInteger(source.page) || source.page < 1))
    ) {
      throw new Error("Invalid reference document or page.");
    }
    const key = JSON.stringify([source.sourceId, source.page ?? null]);
    if (keys.has(key)) throw new Error("Duplicate reference document or page.");
    keys.add(key);
  }
  if (
    sources.reduce((length, source) => length + source.text.length, 0) >
    INPUT_LIMITS.reference
  ) {
    throw new Error(
      `The reference exceeds the ${INPUT_LIMITS.reference} character limit.`,
    );
  }
  if (!sources.some((source) => source.text.trim()))
    throw new Error("Enter a reference document.");
  if (input.answer.length > INPUT_LIMITS.answer) {
    throw new Error(
      `The answer exceeds the ${INPUT_LIMITS.answer} character limit.`,
    );
  }
  if (!input.answer.trim()) throw new Error("Enter an AI answer.");

  const reference = sources.flatMap((source) => {
    const spans = passages(source.text);
    const continues =
      source.page !== undefined &&
      keys.has(JSON.stringify([source.sourceId, source.page + 1])) &&
      !/[.!?]["”']?$/u.test(source.text.trimEnd());
    return spans.flatMap((span, index) =>
      splitAnswerClaims(span).map((part) =>
        preparePassage(part, source, continues && index === spans.length - 1),
      ),
    );
  });
  if (reference.length === 0)
    throw new Error("The reference has no text passages.");
  if (input.atomic) {
    const span = { text: input.answer, start: 0, end: input.answer.length };
    const [parsed] = parsePassage(span);
    return {
      sources,
      reference,
      claims: [
        {
          ...span,
          ...verify(
            span.text,
            parsed?.span.text === span.text ? parsed.fact : null,
            reference,
          ),
          verifiedBy: "rules",
        },
      ] satisfies RuleClaimResult[],
    };
  }
  const claims: RuleClaimResult[] = [];
  const answer = passages(input.answer);
  // A detached qualifier may apply to text on either side.
  let unresolvedAnswerScope = answer.some(
    ({ text }) => !text.endsWith(":") && isScopeMarker(text),
  );
  for (const span of answer) {
    if (isNonFactual(span.text)) continue;
    if (span.text.endsWith(":") && isScopeMarker(span.text)) {
      unresolvedAnswerScope = true;
      continue;
    }
    for (const { span: part, fact, hypothesis } of answerClaims(span)) {
      const finding = unresolvedAnswerScope
        ? {
            verdict: "uncertain" as const,
            ruleId: "scope-unresolved" as const,
            reason:
              "A separate scope heading or qualifier in the answer may affect this claim.",
            evidence: [],
          }
        : verify(hypothesis ?? part.text, fact, reference);
      claims.push({
        ...part,
        ...(hypothesis === undefined ? {} : { hypothesis }),
        ...finding,
        verifiedBy: "rules",
      });
    }
  }

  return { sources, reference, claims };
}

function answerClaims(span: TextSpan): (ReturnType<
  typeof parsePassage
>[number] & {
  hypothesis?: string;
})[] {
  const independent = splitAnswerClaims(span);
  if (independent.length !== 1) return independent;
  if (
    /[,;:?!“”"()]|\b(?:if|unless|except|only|when|while|before|after|without|not|never|no|or|to)\b/iu.test(
      span.text.split(/\s+and\s+/iu)[0],
    )
  )
    return independent;
  const parts = clauses(span);
  if (
    parts.length < 2 ||
    !/\s+and\s+/iu.test(span.text) ||
    span.text.includes(";")
  )
    return independent;
  const prefix =
    /^([\p{L} -]+?\s+(?:includes?|contains?|receives?|offers?|provides?|sells?))\s+\S/iu.exec(
      parts[0].text,
    )?.[1];
  // Recognize a second noun phrase with a determiner or an adjectival modifier.
  // A bare phrase like "handle complaints" could instead be a second verb.
  if (
    !prefix ||
    !parts
      .slice(1)
      .every(
        ({ text }) =>
          /^(?:(?:a|an|the|some)\s+|\p{L}+(?:ary|ive|ous|al|less)\s+)\p{L}/iu.test(
            text,
          ) &&
          !/[,;:?!“”"()]|\b(?:if|unless|except|only|when|while|before|after|without|not|never|no|or|but|is|are|was|were|has|have|can|may|must)\b/iu.test(
            text,
          ),
      )
  )
    return independent;
  return [
    ...parsePassage(parts[0]),
    ...parts.slice(1).map((part) => ({
      span: part,
      fact: null,
      hypothesis: `${prefix} ${part.text}`,
    })),
  ];
}

function splitAnswerClaims(span: TextSpan) {
  const parsed = parsePassage(span);
  if (
    parsed.length !== 1 ||
    !isCompound(span.text) ||
    /[:?!“”"()]|\b(?:if|unless|except|only|because|although|provided|when|while|after|before|without|under|must|may|can|cannot|not|never|no)\b/iu.test(
      span.text,
    )
  )
    return parsed;
  const parts = clauses(span);
  const standalone =
    /^(?:the|a|an)\s+[\p{L}\d -]+?\s+(?:is|are|was|were|has|have|shows?|indicates?|contains?|opens?|closes?)\s+\S/iu;
  return parts.length > 1 &&
    parts.every((part) => standalone.test(part.text) && !isCompound(part.text))
    ? parts.flatMap(parsePassage)
    : parsed;
}

export function countClaims(claims: readonly ClaimResult[]) {
  const counts = {
    supported: 0,
    contradicted: 0,
    unsupported: 0,
    uncertain: 0,
  };
  for (const claim of claims) counts[claim.verdict]++;
  return counts;
}

export function evaluate(input: EvaluationInput): QuickResult {
  if (input?.mode !== undefined && input.mode !== "quick") {
    throw new Error("Only Quick mode is available.");
  }
  const { claims } = prepareEvaluation(input);
  const counts = countClaims(claims);
  const warnings = [
    "Quick uses bounded rules. Paraphrases, implicit context and complex conditions may be unresolved.",
  ];
  if (claims.some((claim) => claim.ruleId === "compound-claim")) {
    warnings.push(
      "Unresolved compound statements are included as single uncertain claims.",
    );
  }
  if (!claims.length) warnings.push("No factual claims were extracted.");
  else if (counts.supported === 0) {
    warnings.push(
      "0% means Quick verified no claims as supported. Read the individual verdicts for contradictions, missing support and uncertainty.",
    );
  }

  return {
    mode: "quick",
    claims,
    counts,
    groundedness: claims.length ? counts.supported / claims.length : null,
    warnings,
  };
}
