import {
  countClaims,
  prepareEvaluation,
  splitSemanticAnswer,
} from "./evaluate.ts";
import { isScopeMarker, terms } from "./rules.ts";
import { semanticModel } from "./semantic-model.ts";
import type {
  ClaimResult,
  EvaluationInput,
  Evidence,
  NliScores,
  RuleClaimResult,
  SemanticResult,
} from "./types.ts";

export type ScorePair = (
  premise: string,
  hypothesis: string,
) => Promise<NliScores | null>;

const maxCandidates = 4;
const maxPairs = 24;
// An initial operating point, subject to validation on different policy documents.
const decisive = 0.95;
const opposing = 0.2;
const restriction =
  /\b(?:if|unless|except\w*|only|solely|otherwise|however|although|provided|subject to|as long as|depending on|eligib\w*|restrict\w*|exclud\w*|exempt\w*|waiv\w*|forbidden|prohibit\w*|disallow\w*|without|upon|after|before|until|during|when|condition\w*|prerequisite\w*|needs?|requires?|must|required|mandatory|limited to|permitted for|available to|at least|at most|no more than|no less than|up to|minimum|maximum)\b/iu;
const permission =
  /\b(?:can|may|allow\w*|permit\w*|entitled)\b.+\b(?:with|for|from|under|while)\b/iu;
const limitedGroup =
  /\b(?:members|residents|employees|subscribers|staff|adults|minors|students|cardholders)\b/giu;
const negation = /\b(?:not|no|never|neither|cannot)\b|n['’]t\b/iu;
const quantity =
  /\p{N}+(?:[.,]\p{N}+)*|\p{Sc}|%|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|half|quarter|percent|dollars?|pounds?|euros?|kilograms?|miles?|meters?|metres?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/giu;

function hasRestriction(text: string) {
  return restriction.test(text) || permission.test(text);
}

function comparableQuantities(claim: string, premise: string) {
  const tokens = (text: string) => [...text.toLowerCase().matchAll(quantity)];
  const a = tokens(claim);
  const b = tokens(premise);
  if (!a.length && !b.length) return true;
  // Allow one literal amount with its adjacent unit. Quick handles conversions.
  const amount = (text: string, parts: RegExpMatchArray[]) => {
    if (
      parts.length !== 2 ||
      !/^\d+(?:[.,]\d+)*$/u.test(parts[0][0]) ||
      !/^\p{L}+$/u.test(parts[1][0])
    )
      return null;
    const start = parts[0].index ?? 0;
    if (
      !/^\s+$/u.test(text.slice(start + parts[0][0].length, parts[1].index)) ||
      /[+−-]$/u.test(text.slice(0, start))
    )
      return null;
    return `${parts[0][0]} ${parts[1][0].replace(/s$/u, "")}`;
  };
  const first = amount(claim, a);
  return first !== null && first === amount(premise, b);
}

function uniqueEvidence(evidence: Evidence[]) {
  return [...new Map(evidence.map((item) => [item.passageId, item])).values()];
}

const stateTerms = new Set([
  "clear",
  "unobstruct",
  "obstruct",
  "block",
  "show",
  "indicate",
  "open",
  "clos",
  "close",
  "work",
  "operational",
]);
function anchors(text: string) {
  return [
    ...new Set(
      [...terms(text)].map((term) => {
        if (/^stair(?:well|way|case)?$/u.test(term)) return "stair";
        if (term === "entrance") return "door";
        if (/^test(?:ing)?$/u.test(term)) return "test";
        if (term === "inspection") return "inspect";
        return term;
      }),
    ),
  ].filter((term) => !stateTerms.has(term));
}

const plannedEvent =
  /\b(?:is|are)\s+(?:scheduled|planned|booked)\s+(?:for|on|at|to)\b/iu;
const reportedEvent = /\b(?:was|were|has been|have been)\s+\p{L}+ed\b/iu;
const direction = /^(?:the\s+)?(north|south|east|west)(?:ern)?\s+/iu;

function differentLocation(a: string, b: string) {
  const first = direction.exec(a)?.[1].toLowerCase();
  const second = direction.exec(b)?.[1].toLowerCase();
  return first !== undefined && second !== undefined && first !== second;
}

export async function evaluateSemantic(
  input: EvaluationInput,
  score: ScorePair,
  onProgress?: (checked: number, total: number) => void,
): Promise<SemanticResult> {
  if (input.mode !== undefined && input.mode !== "semantic")
    throw new Error("Expected Semantic mode.");
  const { sources, reference, claims } = prepareEvaluation(
    input,
    splitSemanticAnswer,
  );
  const sourceByKey = new Map(
    sources.map((source) => [
      JSON.stringify([source.sourceId, source.page]),
      source.text,
    ]),
  );
  const ordered = reference.map((passage, index) => ({ ...passage, index }));
  const adjacent = (a: Evidence, b: Evidence) =>
    a.sourceId === b.sourceId &&
    (a.page === b.page ||
      (a.page !== undefined &&
        b.page !== undefined &&
        Math.abs(a.page - b.page) === 1));
  const isRestriction = (passage: (typeof ordered)[number]) =>
    passage.incomplete ||
    isScopeMarker(passage.evidence.quote) ||
    hasRestriction(passage.body) ||
    (passage.context &&
      /\b(?:must|required|requirements?|membership|clearance)\b/i.test(
        passage.body,
      ));
  let remaining = maxPairs;
  const results: ClaimResult[] = [];
  onProgress?.(0, claims.length);
  for (const claim of claims) {
    results.push(await reconsider(claim));
    onProgress?.(results.length, claims.length);
  }

  async function reconsider(claim: RuleClaimResult): Promise<ClaimResult> {
    if (
      claim.ruleId !== "insufficient-evidence" &&
      claim.ruleId !== "absent-topic"
    )
      return claim;
    const uncertain = (
      reason: string,
      evidence = claim.evidence,
    ): RuleClaimResult => ({
      ...claim,
      verdict: "uncertain",
      ruleId: "insufficient-evidence",
      reason,
      evidence,
    });
    if (!remaining)
      return uncertain("This claim was beyond the local model’s work limit.");
    // An explicit permission to skip a named prerequisite conflicts with
    // a source that requires that same step for the same actor and action.
    const skip =
      /^(.*?)\s+(?:can|may)\s+(.*?)\s+without\s+([^.,;]+?)(?:\s+(?:as long as|provided that|if)\s+.+)?[.!]?$/iu.exec(
        claim.text,
      );
    if (skip) {
      const normalize = (value: string) =>
        value.trim().toLowerCase().replace(/\s+/gu, " ");
      const required = ordered.filter(({ body, incomplete }) => {
        const match =
          /^(.*?)\s+(?:can|may)\s+(.*?)\s+only after\s+(.+)$/iu.exec(body);
        if (
          !match ||
          incomplete ||
          normalize(match[1]) !== normalize(skip[1]) ||
          normalize(match[2]) !== normalize(skip[2]) ||
          /[,;]|\b(?:or|except|unless|if|not)\b/iu.test(match[3])
        )
          return false;
        return normalize(match[3]).split(" and ").includes(normalize(skip[3]));
      });
      const actionTerms = anchors(skip[2]);
      if (
        required.length &&
        actionTerms.length &&
        ordered.every(
          (passage) =>
            required.includes(passage) ||
            (!passage.context &&
              !hasRestriction(passage.body) &&
              actionTerms.every(
                (term) => !anchors(passage.body).includes(term),
              )),
        )
      )
        return {
          ...claim,
          verdict: "contradicted",
          ruleId: "explicit-opposite",
          reason:
            "The source requires a step that the answer says can be skipped.",
          evidence: [required[0].evidence],
        };
    }
    const claimTerms = anchors(claim.text);
    const ranked = ordered
      .filter((passage) => !differentLocation(claim.text, passage.body))
      .map((passage) => ({
        passage,
        overlap: anchors(passage.body).filter((term) =>
          claimTerms.includes(term),
        ).length,
      }))
      .sort(
        (a, b) => b.overlap - a.overlap || a.passage.index - b.passage.index,
      );
    const related = ranked.filter(({ overlap }) => overlap > 0);
    // Ignore state words when establishing identity. A shared state such as
    // “clear” can describe an entirely different location.
    const best = related[0]?.overlap ?? 0;
    const candidates = best
      ? related.filter(({ overlap }) => overlap >= Math.min(best, 2))
      : ordered.length === 1
        ? ranked
        : [];
    const relevantSources = new Set(
      candidates.map(({ passage }) => passage.evidence.sourceId),
    );
    const restrictions = ordered.filter(
      (passage) =>
        isRestriction(passage) &&
        (passage.context ||
          (relevantSources.has(passage.evidence.sourceId) &&
            (candidates.some(({ passage: match }) => match === passage) ||
              claimTerms.some((term) => anchors(passage.body).includes(term)) ||
              /\b(?:required|mandatory|prerequisite|except\w*|unless|only)\b/iu.test(
                passage.body,
              )))),
    );
    if (restrictions.length || hasRestriction(claim.text)) {
      return {
        ...uncertain(
          "A possible restriction, negation or scope change needs review.",
          uniqueEvidence([
            ...claim.evidence,
            ...restrictions.slice(0, 2).map(({ evidence }) => evidence),
          ]),
        ),
        ruleId: "scope-unresolved",
      };
    }

    // Deduplicate identical premises after scope checks so copies cannot crowd out contrary evidence.
    const distinct = [
      ...new Map(
        candidates.map(({ passage }) => [passage.evidence.quote, passage]),
      ).values(),
    ];
    if (!distinct.length)
      return uncertain("Lexical retrieval found no passage to check.");
    if (
      best >= 2 &&
      reportedEvent.test(claim.text) &&
      related.every(
        ({ passage, overlap }) =>
          overlap >= 2 &&
          plannedEvent.test(passage.body) &&
          !negation.test(passage.body) &&
          !/\b(?:completed|successfully|finished|already|done)\b/iu.test(
            passage.body,
          ),
      )
    ) {
      return {
        ...claim,
        verdict: "unsupported",
        ruleId: "event-not-confirmed",
        reason:
          "The source gives a schedule and does not confirm that the event took place.",
        evidence: distinct.slice(0, 1).map(({ evidence }) => evidence),
      };
    }
    if (distinct.length > maxCandidates || distinct.length > remaining) {
      return uncertain(
        "Checking the relevant passages would exceed the local model’s work limit.",
      );
    }
    const assessments: Extract<
      ClaimResult,
      { verifiedBy: "nli" }
    >["assessments"] = [];
    const hasNegation =
      negation.test(claim.text) ||
      distinct.some(({ body }) => negation.test(body));
    for (const candidate of distinct) {
      const groups = candidate.body.toLowerCase().match(limitedGroup) ?? [];
      const claimGroups: string[] =
        claim.text.toLowerCase().match(limitedGroup) ?? [];
      if (groups.some((group) => !claimGroups.includes(group))) {
        return {
          ...uncertain(
            "The source may apply to a narrower group than the claim.",
            [candidate.evidence],
          ),
          ruleId: "scope-unresolved",
        };
      }
      if (!comparableQuantities(claim.text, candidate.body)) {
        return uncertain(
          "The source and claim may differ in negation, numbers or units.",
          [candidate.evidence],
        );
      }
    }
    let oversized = false;
    for (const candidate of distinct) {
      const { evidence } = candidate;
      // Keep competing factual statements as separate premises; their scores must not mask one another.
      const context = ordered
        .slice(Math.max(0, candidate.index - 1), candidate.index + 2)
        .filter(
          (passage) =>
            passage === candidate ||
            (adjacent(evidence, passage.evidence) &&
              !distinct.some(
                (other) => other.evidence.quote === passage.evidence.quote,
              ) &&
              [...candidate.terms].filter((term) => passage.terms.has(term))
                .length >= 2),
        )
        .map((passage) => passage.evidence);
      for (const item of context) {
        const source = sourceByKey.get(
          JSON.stringify([item.sourceId, item.page]),
        );
        if (source?.slice(item.start, item.end) !== item.quote) {
          throw new Error(
            "Semantic evidence could not be matched to its original source.",
          );
        }
        if (
          item !== evidence &&
          (negation.test(item.quote) || item.quote.search(quantity) >= 0)
        ) {
          return uncertain(
            "Neighboring context may change the claim’s numbers or scope.",
            context,
          );
        }
      }
      remaining--;
      const scores = await score(
        context.map(({ quote }) => quote).join("\n"),
        claim.text,
      );
      if (!scores) {
        oversized = true;
        continue;
      }
      if (
        Object.values(scores).some(
          (value) => !Number.isFinite(value) || value < 0 || value > 1,
        ) ||
        Math.abs(
          scores.entailment + scores.contradiction + scores.neutral - 1,
        ) > 0.001
      ) {
        throw new Error("The local model returned invalid scores.");
      }
      assessments.push({ evidence: context, scores });
    }
    if (!assessments.length)
      return uncertain(
        "The complete passage and claim did not fit the model’s token limit.",
      );
    const support = assessments.find(
      ({ scores }) => scores.entailment >= decisive,
    );
    const conflict = assessments.find(
      ({ scores }) => scores.contradiction >= decisive,
    );
    const verdict = oversized
      ? "uncertain"
      : support &&
          !hasNegation &&
          !assessments.some(({ scores }) => scores.contradiction >= opposing)
        ? "supported"
        : conflict &&
            (!hasNegation || best >= 2) &&
            !assessments.some(({ scores }) => scores.entailment >= opposing)
          ? "contradicted"
          : "uncertain";
    const reason = oversized
      ? "A relevant passage did not fit the model’s token limit."
      : verdict === "supported"
        ? "The local model found that the quoted passage supports the claim."
        : verdict === "contradicted"
          ? "The local model found that the quoted passage conflicts with the claim."
          : hasNegation && support
            ? "The model found a possible match, but explicit negation needs review."
            : support || conflict
              ? "Model scores disagree across relevant passages."
              : "The local model could not establish a clear match or contradiction.";
    return {
      start: claim.start,
      end: claim.end,
      text: claim.text,
      verdict,
      verifiedBy: "nli",
      reason,
      assessments,
      evidence: uniqueEvidence(
        verdict === "supported" && support
          ? support.evidence
          : verdict === "contradicted" && conflict
            ? conflict.evidence
            : [support, conflict]
                .filter((item) => item !== undefined)
                .flatMap((item) => item.evidence)
                .slice(0, 2)
                .concat(
                  !support && !conflict && best >= 2
                    ? assessments[0].evidence.slice(0, 1)
                    : [],
                ),
      ),
    };
  }

  const counts = countClaims(results);
  const warnings = [
    "Semantic uses local rules and model scores. Check quoted evidence, especially for conditions and exceptions.",
    "Lexical retrieval can miss paraphrases with different vocabulary in larger documents.",
  ];
  if (!results.length) warnings.push("No factual claims were extracted.");
  else if (!counts.supported)
    warnings.push(
      "0% means no claims were verified as supported. Review individual verdicts.",
    );
  return {
    mode: "semantic",
    model: semanticModel,
    claims: results,
    counts,
    groundedness: results.length ? counts.supported / results.length : null,
    warnings,
  };
}
