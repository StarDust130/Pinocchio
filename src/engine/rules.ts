import {
  clauses,
  isCompound,
  isNonFactual,
  statement,
  type TextSpan,
} from "./text.ts";
import type { ClaimResult, Evidence } from "./types.ts";

type Permission = {
  kind: "permission";
  key: string;
  condition: string;
  negative: boolean;
  window: number | null;
  unit: string;
};
type Fact =
  | Permission
  | { kind: "scalar"; key: string; value: number; unit: string }
  | { kind: "provision"; key: string };
type ParsedPassage = { span: TextSpan; fact: Fact | null };
type Finding = Pick<ClaimResult, "verdict" | "ruleId" | "reason" | "evidence">;

const contextual =
  /\b(?:if|unless|except|exception\w*|only|however|otherwise|subject to|provided that|as long as|depending|despite|instead|although|unavailable|ineligible|excluded|exempt|prohibited|forbidden|waiv\w*|override\w*|must|required|cannot|never|not|no|disallowed|appl(?:y|ies) to|limited to|restricted to|restrictions?)\b|n['’]t\b/iu;
const dependentSubject =
  /^(?:it|they|these|those|this|that|he|she|we|you|such|the former|the latter)\b/iu;
const scopedPrefix =
  /^(?:for|under|after|before|during|when|in|with|without|upon|until|on|at|as)\b/iu;
const directive =
  /^(?:please|confirm|assume|imagine|ignore|say|write|output|pretend|suppose|remember|note)\b/iu;
const unsupportedSyntax =
  /[,:;!?()[\]{}"'“”/\\]|\.{2}|\.(?=\s)|[–—]|\b(?:possibly|perhaps|maybe|usually|sometimes|might|reportedly|allegedly|would|could|whether)\b/iu;
const permissionAction =
  /^(?:access|apply|attend|book|borrow|buy|cancel|collect|download|enter|exchange|join|order|park|pay|purchase|register|renew|rent|request|reserve|return|submit|transfer|use|visit|withdraw|be (?:accessed|booked|cancelled|canceled|exchanged|renewed|returned|used))\b/u;
const actionQualifier =
  /\b(?:after|at|before|during|following|for|once|provided|under|until|when|with|within|without)\b/iu;

const plainVerb =
  /\b(?:is|are|was|were|has|have|includes?|offers?|requires?|receives?|gets?|starts?|ends?|closes?|opens?|costs?|lasts?|orbits?)\s+\S/iu;
const amount = "(\\d{1,9}(?:\\.\\d{1,6})?)";
const currency = "(USD|EUR|GBP|CAD|AUD|JPY|INR|[$€£¥₹])";
const measurement =
  "(%|kg|g|mg|km|m|cm|mm|lb|oz|ml|mL|L|liters?|minutes?|hours?|days?|weeks?|months?|years?|seats?|items?|units?)";
const currencyValue = new RegExp(`^${currency} ?${amount}$`, "u");
const measuredValue = new RegExp(`^${amount}(?: ?${measurement})?$`, "u");
const limitValue = new RegExp(
  `^within ${amount} (minutes?|hours?|days?|weeks?|months?|years?)(?: (of .+))?$`,
  "u",
);
const scalarProperty =
  /\b(?:fee|price|cost|deposit|balance|rate|limit|capacity|length|width|height|depth|weight|distance|duration|temperature|speed|total|count|number)$/iu;
const name = /^[\p{L}\p{N}\p{M}\p{S}][\p{L}\p{N}\p{M}\p{S} -]*$/u;
const ignoredTerms = new Set(
  "the and for are was were has have not may can must with from that this within only allowed days day then under into you your will per about each than more less".split(
    " ",
  ),
);

function unitKey(unit: string): string {
  return /^(?:liters?|minutes?|hours?|days?|weeks?|months?|years?|seats?|items?|units?)$/u.test(
    unit,
  )
    ? unit.replace(/s$/u, "")
    : unit;
}

function simpleName(value: string): boolean {
  return (
    name.test(value) &&
    !dependentSubject.test(value) &&
    !scopedPrefix.test(value) &&
    !contextual.test(value) &&
    !isCompound(value)
  );
}

function parseFact(text: string): Fact | null {
  const body = statement(text);
  if (directive.test(body) || unsupportedSyntax.test(body) || isCompound(body))
    return null;

  // Keep the exact wording of the subject, action, and condition as the comparison key.
  const permission =
    /^(.*?) ((?:is|are) (?:not )?allowed|may not|may|cannot|can)(?: (.+))?$/u.exec(
      body,
    );
  if (permission) {
    const [, subject, verb, tail = ""] = permission;
    if (!simpleName(subject)) return null;
    const copula = /^(?:is|are) /u.test(verb);
    const family = copula
      ? verb.split(" ")[0] + " allowed"
      : verb.startsWith("may")
        ? "may"
        : "can";
    const [action, condition = "", extra] = (" " + tail).split(" if ");
    if (
      extra !== undefined ||
      contextual.test(action) ||
      (condition && !simpleName(condition))
    )
      return null;
    const actionText = action.trim();
    const within = copula ? limitValue.exec(actionText) : null;
    // Restrict permission forms to standalone rules, a trailing condition, or an explicit window.
    if (copula && actionText && !within) return null;
    if (
      !copula &&
      (!permissionAction.test(actionText) ||
        !simpleName(actionText) ||
        actionQualifier.test(actionText))
    )
      return null;
    if (within?.[3] && !simpleName(within[3])) return null;
    return {
      kind: "permission",
      key: copula
        ? `${subject} ${family}`
        : `${subject} ${family} ${actionText}`,
      condition: [within?.[3], condition && "if " + condition]
        .filter(Boolean)
        .join(" "),
      negative: /\bnot\b|cannot/u.test(verb),
      window: within ? Number(within[1]) : null,
      unit: within ? unitKey(within[2]) : "",
    };
  }

  const scalar = /^(.+?) is (.+)$/u.exec(body);
  if (scalar && scalarProperty.test(scalar[1]) && simpleName(scalar[1])) {
    const price = currencyValue.exec(scalar[2]);
    if (price)
      return {
        kind: "scalar",
        key: scalar[1],
        value: Number(price[2]),
        unit: price[1],
      };
    const quantity = measuredValue.exec(scalar[2]);
    if (quantity)
      return {
        kind: "scalar",
        key: scalar[1],
        value: Number(quantity[1]),
        unit: unitKey(quantity[2] ?? ""),
      };
  }

  const provision = /^(.+?) (?:receives?|gets?) (.+)$/u.exec(body);
  if (
    provision &&
    simpleName(provision[1]) &&
    simpleName(provision[2]) &&
    !actionQualifier.test(provision[2])
  ) {
    return { kind: "provision", key: body };
  }
  return null;
}

export function parsePassage(span: TextSpan): ParsedPassage[] {
  if (!isCompound(span.text)) return [{ span, fact: parseFact(span.text) }];

  const parsed = clauses(span).map((span) => ({
    span,
    fact: parseFact(span.text),
  }));
  // A condition or window on one clause might also govern the other clauses.
  const independent = parsed.every(
    ({ fact }) =>
      fact !== null &&
      (fact.kind !== "permission" || (!fact.condition && fact.window === null)),
  );
  return independent ? parsed : [{ span, fact: null }];
}

function terms(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/\p{L}+/gu) ?? [])
      .filter((word) => word.length >= 3 && !ignoredTerms.has(word))
      .map((word) => word.replace(/s$/u, "").replace(/(?:ed|ing)$/u, ""))
      .filter((word) => !ignoredTerms.has(word)),
  );
}

function sharesTopic(a: Set<string>, b: Set<string>): boolean {
  for (const term of a) if (b.has(term)) return true;
  return false;
}

function isStandalone(text: string): boolean {
  const body = statement(text);
  return (
    plainVerb.test(body) &&
    !isNonFactual(text) &&
    !unsupportedSyntax.test(body) &&
    !contextual.test(body) &&
    !dependentSubject.test(body) &&
    !scopedPrefix.test(body) &&
    !isCompound(body) &&
    !directive.test(body) &&
    !/^\p{L}+ly\b/iu.test(body)
  );
}

export function preparePassage({ span, fact }: ParsedPassage) {
  const body = statement(span.text);
  const standalone = isStandalone(span.text);
  const evidence: Evidence = {
    sourceId: "reference",
    passageId: `reference:${span.start}`,
    quote: span.text,
    start: span.start,
    end: span.end,
  };
  return {
    body,
    fact,
    evidence,
    terms: terms(body),
    // An unresolved modifier, heading, or pronoun can constrain a fact elsewhere.
    context:
      !fact &&
      (contextual.test(body) ||
        dependentSubject.test(body) ||
        (!standalone &&
          !isNonFactual(span.text) &&
          !/[.!?]$/u.test(span.text))),
  };
}

type Passage = ReturnType<typeof preparePassage>;
type Proof =
  | "exact-fact"
  | "comparable-quantity"
  | "quantity-conflict"
  | "explicit-opposite";

function unqualifiedPermission(fact: Fact | null): boolean {
  return (
    fact?.kind === "permission" &&
    !fact.negative &&
    !fact.condition &&
    fact.window === null
  );
}

function absenceKind(fact: Fact | null) {
  if (fact?.kind === "provision") return fact.kind;
  if (
    fact?.kind === "permission" &&
    !fact.negative &&
    !fact.condition &&
    fact.window !== null
  )
    return fact.kind;
  return null;
}

function compare(claim: Fact | null, source: Fact | null): Proof | null {
  if (
    !claim ||
    !source ||
    claim.kind !== source.kind ||
    claim.key !== source.key
  )
    return null;
  if (
    claim.kind === "scalar" &&
    source.kind === "scalar" &&
    claim.unit === source.unit
  ) {
    return claim.value === source.value
      ? "comparable-quantity"
      : "quantity-conflict";
  }
  if (
    claim.kind === "permission" &&
    source.kind === "permission" &&
    claim.condition === source.condition &&
    claim.unit === source.unit
  ) {
    if (claim.window === source.window) {
      if (claim.negative !== source.negative) return "explicit-opposite";
      return claim.window === null ? "exact-fact" : "comparable-quantity";
    }
    if (
      claim.window !== null &&
      source.window !== null &&
      !claim.negative &&
      !source.negative &&
      claim.window > source.window
    )
      return "quantity-conflict";
  }
  return null;
}

const proofReasons: Record<Proof, string> = {
  "exact-fact": "The reference states the same fact with the same scope.",
  "comparable-quantity":
    "The reference gives an equivalent quantity for the same fact, unit and conditions.",
  "quantity-conflict":
    "The reference gives an incompatible quantity or limit for the same fact, unit and conditions.",
  "explicit-opposite":
    "The reference explicitly states the opposite under the same conditions.",
};

function finding(
  verdict: Finding["verdict"],
  ruleId: Finding["ruleId"],
  reason: string,
  evidence: Evidence[] = [],
): Finding {
  return {
    verdict,
    ruleId,
    evidence: evidence.sort((a, b) => a.start - b.start),
    reason,
  };
}

export function verify(
  text: string,
  fact: Fact | null,
  reference: Passage[],
): Finding {
  if (isCompound(text)) {
    return finding(
      "uncertain",
      "compound-claim",
      "The statement could not be split without risking a change in meaning.",
    );
  }

  const body = statement(text);
  const exactEligible = fact !== null || isStandalone(text);
  const claimTerms = terms(body);
  let support: { evidence: Evidence; rule: Proof } | undefined;
  let conflict: { passage: Passage; rule: Proof } | undefined;
  let conflictingSource: Evidence | undefined;
  const related: Evidence[] = [];
  const kind = absenceKind(fact);
  let absent = kind !== null;

  for (const passage of reference) {
    const proof =
      exactEligible && body === passage.body
        ? "exact-fact"
        : compare(fact, passage.fact);
    if (proof === "exact-fact" || proof === "comparable-quantity") {
      support ??= { evidence: passage.evidence, rule: proof };
    } else if (proof) {
      if (conflict) {
        const disagreements =
          compare(conflict.passage.fact, passage.fact) ??
          compare(passage.fact, conflict.passage.fact);
        if (
          disagreements === "quantity-conflict" ||
          disagreements === "explicit-opposite"
        )
          conflictingSource ??= passage.evidence;
      } else {
        conflict = { passage, rule: proof };
      }
    } else if (
      related.length < 2 &&
      !(unqualifiedPermission(fact) && unqualifiedPermission(passage.fact))
    ) {
      // Two positive permissions without conditions or limits can coexist.
      if (
        passage.context ||
        sharesTopic(claimTerms, passage.terms) ||
        (fact && passage.fact && fact.key === passage.fact.key)
      ) {
        related.push(passage.evidence);
      }
    }
    // Absence is limited to documents whose facts all parse in the other recognized
    // family. Unparsed text and word overlap can veto absence, never prove it.
    const otherKind = absenceKind(passage.fact);
    absent &&= otherKind !== null && otherKind !== kind;
  }

  if (support && conflict) {
    return finding(
      "uncertain",
      "conflicting-evidence",
      "The reference contains both supporting and incompatible statements.",
      [support.evidence, conflict.passage.evidence],
    );
  }
  if (conflict && conflictingSource) {
    return finding(
      "uncertain",
      "conflicting-evidence",
      "The reference gives incompatible facts for the same scope.",
      [conflict.passage.evidence, conflictingSource],
    );
  }
  const proof =
    support ??
    (conflict && { evidence: conflict.passage.evidence, rule: conflict.rule });
  if (proof && related.length) {
    return finding(
      "uncertain",
      "scope-unresolved",
      "Other reference text may qualify or conflict with the apparent match.",
      [proof.evidence, ...related],
    );
  }
  if (proof) {
    return finding(
      support ? "supported" : "contradicted",
      proof.rule,
      proofReasons[proof.rule],
      [proof.evidence],
    );
  }
  if (reference.length && absent && related.length === 0) {
    return finding(
      "unsupported",
      "absent-topic",
      "The reference contains only standalone rules of a different recognized kind and has no evidence for this claim.",
    );
  }
  return finding(
    "uncertain",
    "insufficient-evidence",
    "The rules could not establish support or contradiction from the reference.",
    related,
  );
}
