import { countClaims, prepareEvaluation } from "./evaluate.ts";
import { parseQuantity } from "./quantity.ts";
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

const maxCandidates = 6;
const maxPairs = 24;
// An initial operating point, subject to validation on different policy documents.
const decisive = 0.95;
const opposing = 0.2;
const restriction =
  /\b(?:only(?:\s+after)?|unless|except(?:ion)?|if|provided that|subject to|as long as|without|before|after|during|until|when|limited to|at least|at most|no more than|no less than|up to)\b/iu;
const detachedRequirement =
  /\b(?:required|requires?|must|mandatory|prerequisite|waiv\w*|exempt\w*|appl(?:y|ies) to|eligib\w*)\b/iu;
const permission =
  /\b(?:can|may|allow\w*|permit\w*|entitled)\b.+\b(?:with|for|from|under|while)\b/iu;
const limitedGroup =
  /\b(?:members|residents|employees|subscribers|staff|adults|minors|students|cardholders)\b/giu;
const negation = /\b(?:not|no|never|neither|cannot)\b|n['’]t\b/iu;
const quantity =
  /\p{N}+(?:[.,]\p{N}+)*|\p{Sc}|%|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|half|quarter|percent|dollars?|pounds?|euros?|kilograms?|miles?|meters?|metres?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/giu;

function scopeTerms(text: string) {
  const marker = restriction.exec(text) ?? permission.exec(text);
  if (!marker) return [];
  // A purpose clause after a time anchor is not part of that anchor.
  if (/^(?:after|before|during|until|when)$/iu.test(marker[0]))
    return anchors(
      text.slice(marker.index + marker[0].length).split(/\s+to\s+/iu)[0],
    );
  return anchors(text.slice(marker.index));
}

function subject(text: string) {
  return /^(?:the |an? )?([\p{L}][\p{L} -]*?)\s+(?:is|are|was|were|has|have|contains?|includes?|lives?|resides?|can|may|does|doesn['’]t|opens?|closes?|uses?|sells?|receives?)\b/iu
    .exec(text)?.[1]
    .trim()
    .toLowerCase();
}

function comparableQuantities(claim: string, premise: string) {
  const singleAmount = (text: string) => {
    const matches = [...text.matchAll(/\p{N}+(?:[.,]\p{N}+)*/gu)];
    if (matches.length !== 1) return null;
    const [{ 0: number, index }] = matches;
    const before = text.slice(0, index);
    const after = text.slice(index + number.length);
    if (/[+−-]\s*$/u.test(before)) return null;
    const currency = /(?:\p{Sc}|\b[A-Za-z]{3})\s*$/u.exec(before)?.[0];
    const unit = /^(?:\s+|[-‑])?[\p{L}%]+/u.exec(after)?.[0];
    const prefixed = currency && parseQuantity(currency + number);
    if (
      currency &&
      prefixed &&
      before.slice(0, -currency.length).search(quantity) < 0 &&
      after.search(quantity) < 0
    )
      return prefixed;
    if (
      !unit ||
      before.search(quantity) >= 0 ||
      after.slice(unit.length).search(quantity) >= 0
    )
      return null;
    return parseQuantity(number + unit.replace(/^[-‑]/u, " "));
  };
  if (claim.search(quantity) < 0 && premise.search(quantity) < 0) return true;
  const a = singleAmount(claim);
  const b = singleAmount(premise);
  return a !== null && b !== null && a.unit === b.unit && a.value === b.value;
}

function samePredicateDifferentName(claim: string, premise: string) {
  const named = /^(\p{Lu}[\p{L}-]+)\s+(\p{Ll}.+?)[.!]?$/u;
  const a = named.exec(claim);
  const b = named.exec(premise);
  const pronoun =
    /^(?:the|this|that|these|those|he|she|it|they|we|you|i|there|a|an|some|all|each|every|several|both|none)$/iu;
  return Boolean(
    a &&
    b &&
    a[1] !== b[1] &&
    !pronoun.test(a[1]) &&
    !pronoun.test(b[1]) &&
    a[2] === b[2],
  );
}

function addsUnlistedItem(claim: string, premise: string) {
  const listing =
    /^([\p{L} -]+?\s+(?:contains?|includes?|offers?|provides?))\s+(.+)$/iu;
  const a = listing.exec(claim);
  const b = listing.exec(premise);
  if (
    !a ||
    !b ||
    a[1].toLowerCase() !== b[1].toLowerCase() ||
    /\b(?:only|exclusively|solely|no other)\b/iu.test(b[2]) ||
    /\band\b/iu.test(a[2]) ||
    restriction.test(premise) ||
    negation.test(premise) ||
    /\b(?:exactly|nothing else|exhaustive)\b/iu.test(premise)
  )
    return false;
  const item = a[2]
    .replace(/^(?:an?|the)\s+/iu, "")
    .replace(/[.!]$/u, "")
    .trim();
  // A literal new object can coexist with the listed objects.
  return (
    /^[\p{L}-]+$/u.test(item) &&
    [...terms(item)].length > 0 &&
    [...terms(item)].every((word) => !terms(b[2]).has(word))
  );
}

function uniqueEvidence(evidence: Evidence[]) {
  return [...new Map(evidence.map((item) => [item.passageId, item])).values()];
}

function anchors(text: string) {
  return [
    ...new Set(
      [...terms(text)].map((term) => term.replace(/(ct|at)ion$/u, "$1")),
    ),
  ];
}

function differentSubject(a: string | undefined, b: string | undefined) {
  if (!a || !b || a === b) return false;
  if (direction.test(a) && direction.test(b) && !differentLocation(a, b))
    return false;
  const first = a.split(" ");
  const second = b.split(" ");
  // Distinct modifiers on the same object are not interchangeable.
  return (
    first.length > 1 &&
    second.length > 1 &&
    first.at(-1) === second.at(-1) &&
    !first.every((word) => second.includes(word)) &&
    !second.every((word) => first.includes(word))
  );
}

function orderedEvents(text: string) {
  const [start, marker, end] = text.split(/\s+(before|after)\s+/iu);
  if (!end) return;
  return {
    marker: marker.toLowerCase(),
    start: anchors(start),
    end: anchors(end),
  };
}

function possibleReversal(claim: string, premise: string) {
  const a = orderedEvents(claim);
  const b = orderedEvents(premise);
  if (!a || !b) return false;
  const crosses =
    a.start.some((term) => b.end.includes(term)) &&
    a.end.some((term) => b.start.includes(term));
  const parallels =
    a.start.some((term) => b.start.includes(term)) &&
    a.end.some((term) => b.end.includes(term));
  return a.marker === b.marker ? crosses && !parallels : parallels && !crosses;
}

function swappedParticipants(claim: string, premise: string) {
  const action = /^(the [\p{L}-]+)\s+(\p{L}+)\s+(the [\p{L}-]+)[.!]?$/iu;
  const a = action.exec(claim.toLowerCase());
  const b = action.exec(premise.toLowerCase());
  return (
    a !== null &&
    b !== null &&
    a[1] !== a[3] &&
    a[1] === b[3] &&
    a[2] === b[2] &&
    a[3] === b[1]
  );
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
  const { sources, reference, claims } = prepareEvaluation(input);
  const sourceByKey = new Map(
    sources.map((source) => [
      JSON.stringify([source.sourceId, source.page]),
      source.text,
    ]),
  );
  const ordered = reference.map((passage, index) => ({
    ...passage,
    index,
    anchors: anchors(passage.body),
    subject: subject(passage.body),
  }));
  const adjacent = (a: Evidence, b: Evidence) =>
    a.sourceId === b.sourceId &&
    (a.page === b.page ||
      (a.page !== undefined &&
        b.page !== undefined &&
        Math.abs(a.page - b.page) === 1));
  const frequencies = new Map<string, number>();
  for (const passage of ordered)
    for (const term of passage.anchors)
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  const eligible = (claim: RuleClaimResult) =>
    ["insufficient-evidence", "absent-topic", "scope-unresolved"].includes(
      claim.ruleId,
    );
  let pending = claims.filter(eligible).length;
  let remaining = maxPairs;
  const results: ClaimResult[] = [];
  onProgress?.(0, claims.length);
  for (const claim of claims) {
    results.push(await reconsider(claim));
    onProgress?.(results.length, claims.length);
  }

  async function reconsider(claim: RuleClaimResult): Promise<ClaimResult> {
    if (!eligible(claim)) return claim;
    const claimBudget = Math.min(
      maxCandidates,
      Math.max(1, Math.floor(remaining / pending)),
    );
    pending--;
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
    const unresolvedAnswer =
      claim.ruleId === "scope-unresolved" && !claim.evidence.length;
    if (skip && !unresolvedAnswer) {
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
              !restriction.test(passage.body) &&
              actionTerms.every(
                (term) => !anchors(passage.body).includes(term),
              )),
        )
      )
        return {
          ...claim,
          verdict: "contradicted",
          ruleId: "explicit-opposite",
          reason: `The source requires ${skip[3].trim()}, which the answer says can be skipped.`,
          evidence: [required[0].evidence],
        };
    }
    const hypothesis = claim.hypothesis ?? claim.text;
    const claimTerms = anchors(hypothesis);
    const claimSubject = subject(hypothesis);
    const subjectTerms = new Set(claimSubject ? anchors(claimSubject) : []);
    const ranked = ordered
      .filter((passage) => !differentLocation(claim.text, passage.body))
      .map((passage) => ({
        passage,
        weight: passage.anchors.reduce(
          (sum, term) =>
            sum +
            (claimTerms.includes(term)
              ? Math.log1p(ordered.length / frequencies.get(term)!)
              : 0),
          0,
        ),
        overlap: passage.anchors.filter((term) => claimTerms.includes(term))
          .length,
        detail: passage.anchors.filter(
          (term) => claimTerms.includes(term) && !subjectTerms.has(term),
        ).length,
      }))
      .sort(
        (a, b) =>
          b.weight - a.weight ||
          b.overlap - a.overlap ||
          a.passage.index - b.passage.index,
      );
    const related = ranked.filter(({ overlap }) => overlap > 0);
    const best = related.reduce((n, item) => Math.max(n, item.overlap), 0);
    const candidates = ranked.length <= maxCandidates ? ranked : related;
    const relevantSources = new Set(
      candidates.map(({ passage }) => passage.evidence.sourceId),
    );
    const detached = ordered.filter(
      (passage) =>
        relevantSources.has(passage.evidence.sourceId) &&
        !differentLocation(claim.text, passage.body) &&
        (isScopeMarker(passage.evidence.quote) ||
          (passage.context &&
            /^(?:only|except|unless|subject to)\b/iu.test(passage.body)) ||
          (!passage.fact &&
            /\b(?:can|may|permit\w*|allow\w*|access|entry)\b/iu.test(
              claim.text,
            ) &&
            detachedRequirement.test(passage.body) &&
            !restriction.test(passage.body))),
    );

    if (!candidates.length)
      return uncertain("Lexical retrieval found no passage to check.");
    if (
      ranked.length === ordered.length &&
      ranked.length <= maxCandidates &&
      !detached.length &&
      !unresolvedAnswer &&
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
        evidence: candidates.slice(0, 1).map(({ passage }) => passage.evidence),
      };
    }
    const counter = candidates.find(({ passage }) =>
      /\b(?:unless|except|only|not|never|cannot|must|required|at least|at most|supersedes|revised|effective|excludes?)\b/iu.test(
        passage.body,
      ),
    );
    const selected = candidates.slice(0, claimBudget);
    if (counter && claimBudget > 1 && !selected.includes(counter))
      selected[claimBudget - 1] = counter;
    if (!selected.length) {
      return uncertain(
        "Checking the relevant passages would exceed the local model’s work limit.",
      );
    }
    type Assessment = Extract<
      ClaimResult,
      { verifiedBy: "nli" }
    >["assessments"][number];
    const assessments: (Assessment & {
      block?: string;
      aligned: boolean;
      different: boolean;
      missing: boolean;
      words: Set<string>;
    })[] = [];
    const detailFound = selected.some(({ detail }) => detail > 0);
    const claimGroups = new Set(
      hypothesis.toLowerCase().match(limitedGroup) ?? [],
    );
    let oversized = false;
    // Reuse only identical contextualized model inputs, retaining each source in assessments.
    const scored = new Map<string, NliScores | null>();
    for (const { passage: candidate, overlap } of selected) {
      const { evidence } = candidate;
      // Keep competing factual statements as separate premises; their scores must not mask one another.
      const context = ordered
        .slice(Math.max(0, candidate.index - 1), candidate.index + 2)
        .filter(
          (passage) =>
            passage === candidate ||
            (adjacent(evidence, passage.evidence) &&
              !differentLocation(claim.text, passage.body) &&
              (/^(?:only|except|unless)\b/iu.test(passage.body) ||
                isScopeMarker(passage.body) ||
                (passage.index < candidate.index &&
                  /^(?:it|they|he|she)\b/iu.test(candidate.body)) ||
                (passage.index > candidate.index &&
                  candidate.subject === claimSubject &&
                  claimSubject !== undefined &&
                  /^(?:it|they|he|she)\b/iu.test(passage.body)))),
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
      }
      const input = context.map(({ quote }) => quote).join("\n");
      if (!scored.has(input)) {
        remaining--;
        scored.set(input, await score(input, hypothesis));
      }
      const scores = scored.get(input);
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
      const premise = context.map(({ quote }) => quote).join(" ");
      const narrower = (premise.toLowerCase().match(limitedGroup) ?? []).some(
        (group) => !claimGroups.has(group),
      );
      const missingQualifier = scopeTerms(premise).some(
        (term) => !claimTerms.includes(term),
      );
      const words = new Set(anchors(premise));
      const additionalQualifier = scopeTerms(hypothesis).some(
        (term) => !words.has(term),
      );
      const dependent = /^(?:she|he|it|they)\b/iu.test(candidate.body);
      const antecedent = context.find(
        (item) =>
          item !== evidence &&
          item.sourceId === evidence.sourceId &&
          (item.page === evidence.page
            ? item.end <= evidence.start
            : (item.page ?? 0) + 1 === evidence.page),
      );
      const names = antecedent?.quote.match(/\b\p{Lu}\p{Ll}+\b/gu) ?? [];
      const unclear =
        dependent &&
        (!antecedent ||
          names.length !== 1 ||
          !hypothesis.includes(names[0]) ||
          /\b(?:and|or)\b/iu.test(antecedent.quote));
      const block =
        unclear ||
        /^(?:she|he|it|they)\b/iu.test(hypothesis) ||
        (/\b(?:must|shall|required)\b/iu.test(hypothesis) &&
          /\b(?:may|can|optional)\b/iu.test(premise)) ||
        (/\b(?:all|every|each)\b/iu.test(hypothesis) &&
          /\b(?:some|several)\b/iu.test(premise)) ||
        unresolvedAnswer ||
        detached.length ||
        candidate.incomplete ||
        narrower ||
        missingQualifier ||
        additionalQualifier ||
        possibleReversal(hypothesis, premise)
          ? "A condition or scope difference could change this claim."
          : !comparableQuantities(hypothesis, premise)
            ? "The numbers or units could not be matched safely."
            : undefined;
      const aligned = overlap > 0;
      const different =
        differentSubject(claimSubject, candidate.subject) ||
        swappedParticipants(hypothesis, premise);
      const missing =
        !block &&
        (samePredicateDifferentName(hypothesis, premise) ||
          (scores.entailment < opposing &&
            addsUnlistedItem(hypothesis, premise)));
      assessments.push({
        evidence: context,
        scores,
        aligned,
        block,
        different,
        missing,
        words,
      });
    }
    if (!assessments.length)
      return uncertain(
        "The complete passage and claim did not fit the model’s token limit.",
      );
    // Prefer the strongest usable inference. For identical inputs retain the
    // historical last-citation tie break while keeping all assessments.
    const support = assessments
      .filter(
        ({ scores, different, missing, block, evidence }) =>
          !different &&
          !missing &&
          !block &&
          scores.entailment >= decisive &&
          negation.test(hypothesis) ===
            negation.test(evidence.map(({ quote }) => quote).join(" ")),
      )
      .sort((a, b) => a.scores.entailment - b.scores.entailment)
      .at(-1);
    const conflict = assessments.find(
      ({ scores, aligned, different, missing, block, evidence }) =>
        aligned &&
        !different &&
        !missing &&
        !block &&
        scores.contradiction >= decisive &&
        !(
          /\b(?:all|every|each)\b/iu.test(hypothesis) &&
          evidence.some(({ quote }) => /\b(?:some|several)\b/iu.test(quote))
        ) &&
        // One description of a person's role or membership need not rule out another.
        !(
          !detailFound &&
          /^[\p{Lu}][\p{L} -]*?\s+is\s+(?:an?\s+|probably\s+an?\s+)/u.test(
            claim.text,
          ) &&
          evidence.every(({ quote }) => !negation.test(quote))
        ),
    );
    const incomplete =
      oversized ||
      candidates.some(
        (item) =>
          !selected.includes(item) &&
          (item === counter ||
            item.passage.context ||
            item.overlap >= Math.max(1, best - 1) ||
            (claimSubject && item.passage.subject === claimSubject) ||
            ranked.length <= maxCandidates),
      );
    const scoped = assessments.find(
      ({ block, aligned, different, scores }) =>
        block &&
        !different &&
        aligned &&
        Math.max(scores.entailment, scores.contradiction) >= opposing,
    );
    const covered =
      !incomplete &&
      !unresolvedAnswer &&
      !detached.length &&
      ordered.length === assessments.length;
    const missingEvidence =
      covered &&
      assessments.some(({ missing }) => missing) &&
      assessments.every(
        ({ missing, scores }) => missing || scores.neutral >= 0.9,
      );
    const noProof =
      !incomplete &&
      !detached.length &&
      !scopeTerms(hypothesis).length &&
      !negation.test(hypothesis) &&
      hypothesis.search(quantity) < 0 &&
      claimSubject !== undefined &&
      assessments.length === candidates.length &&
      ordered.length === candidates.length &&
      candidates.every(({ passage }) => !passage.context) &&
      ((claim.hypothesis !== undefined && best > 0) ||
        candidates.some(
          ({ passage, detail }) =>
            passage.subject === claimSubject && detail === 0,
        )) &&
      assessments.every(({ scores }) => scores.neutral >= 0.9);
    const opposingSupport =
      support &&
      assessments.some(
        ({ scores, aligned, different, words }) =>
          !different &&
          scores.contradiction >= opposing &&
          (aligned || [...words].some((term) => support.words.has(term))),
      );
    const opposingConflict = assessments.some(
      ({ scores, aligned, different }) =>
        aligned && !different && scores.entailment >= opposing,
    );
    const verdict =
      incomplete || scoped
        ? "uncertain"
        : support && !opposingSupport
          ? "supported"
          : conflict && !opposingConflict
            ? "contradicted"
            : noProof || missingEvidence
              ? "unsupported"
              : "uncertain";
    const reason = incomplete
      ? "Some relevant passages exceeded the local comparison limits."
      : (scoped?.block ??
        (verdict === "unsupported"
          ? "The source does not establish this detail."
          : verdict === "supported"
            ? "The quoted source supports this claim."
            : verdict === "contradicted"
              ? "The quoted source and the claim give incompatible information."
              : support || conflict
                ? "Model scores disagree across relevant passages."
                : "The available evidence leaves this claim unresolved."));
    return {
      start: claim.start,
      end: claim.end,
      text: claim.text,
      ...(claim.hypothesis === undefined ? {} : { hypothesis }),
      verdict,
      verifiedBy: "nli",
      reason,
      assessments: assessments.map(({ evidence, scores }) => ({
        evidence,
        scores,
      })),
      evidence: uniqueEvidence(
        verdict === "supported" && support
          ? support.evidence
          : verdict === "contradicted" && conflict
            ? conflict.evidence
            : [support, conflict, scoped]
                .filter((item) => item !== undefined)
                .flatMap((item) => item.evidence)
                .slice(0, 2)
                .concat(
                  !support && !conflict && best >= 2
                    ? assessments[0].evidence.slice(0, 1)
                    : [],
                )
                .concat(detached.slice(0, 1).map(({ evidence }) => evidence))
                .slice(0, 2),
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
