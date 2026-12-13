import {
  clauses,
  isCompound,
  isNonFactual,
  statement,
  sharedObjectClaims,
  type TextSpan,
} from "./text.ts";
import {
  amount,
  elapsed,
  parseQuantity,
  quantity,
  type Quantity,
} from "./quantity.ts";
import type { Evidence, RuleClaimResult, SourceText } from "./types.ts";

type Permission = {
  kind: "permission";
  key: string;
  condition: string;
  negative: boolean;
  window: Quantity | null;
};
type Bound = "at least" | "at most" | "less than" | "more than";
type Fact =
  | Permission
  | { kind: "sequence"; key: string; order: "before" | "only after" }
  | { kind: "date"; key: string; date: string }
  | { kind: "range"; key: string; low: bigint; high: bigint; unit: string }
  | ({ kind: "scalar"; key: string; bound?: Bound } & Quantity)
  | { kind: "provision"; key: string; list?: string[] }
  | { kind: "residence"; key: string; negative: boolean }
  | { kind: "description"; key: string; subject: string; negative: boolean };
type ParsedPassage = { span: TextSpan; fact: Fact | null };
type Finding = Pick<
  RuleClaimResult,
  "verdict" | "ruleId" | "reason" | "evidence"
>;

const contextual =
  /\b(?:if|unless|except|exception\w*|only|exclusively|however|otherwise|subject to|provided that|as long as|depending|despite|instead|although|unavailable|ineligible|exclud(?:e[ds]?|ing)|exempt|prohibited|forbidden|waiv\w*|override\w*|must|required|cannot|never|not|no|disallowed|appl(?:y|ies) to|limited to|restricted to|restrictions?)\b|n['’]t\b/iu;
const dependentSubject =
  /^(?:it|they|these|those|this|that|he|she|we|you|such|the former|the latter)\b/iu;
const scopedPrefix =
  /^(?:for|under|after|before|during|when|in|with|without|upon|until|on|at|as)\b/iu;
const directive =
  /^(?:please|confirm|assume|imagine|ignore|say|write|output|pretend|suppose|remember|note)\b/iu;
const unsupportedSyntax =
  /[:;!?()[\]{}"'“”/\\]|\.{2}|\.(?=\s)|[–—]|\b(?:possibly|perhaps|maybe|usually|sometimes|might|reportedly|allegedly|would|could|whether)\b/iu;
const permissionAction =
  /^(?:access|approve|publish|sign|upload|apply|attend|book|borrow|buy|cancel|collect|download|enter|exchange|join|order|park|pay|purchase|register|renew|rent|request|reserve|return|submit|transfer|use|visit|withdraw|be (?:accessed|booked|cancelled|canceled|exchanged|renewed|returned|used))\b/u;
const actionQualifier =
  /\b(?:after|at|before|during|following|for|once|provided|under|until|when|with|within|without)\b/iu;

const plainVerb =
  /\b(?:is|are|was|were|has|have|includes?|offers?|requires?|receives?|gets?|starts?|ends?|closes?|opens?|costs?|lasts?|orbits?)\s+\S/iu;
const limitValue = new RegExp(
  `^within\\s+${amount}\\s+(minutes?|hours?|days?|weeks?|months?|years?)(?:\\s+of\\s+(.+))?$`,
  "iu",
);
const scalarProperty =
  /\b(?:fee|price|cost|deposit|load|clearance|lifetime|balance|rate|limit|capacity|length|width|height|depth|weight|distance|duration|temperature|speed|total|count|number)$/iu;
const name = /^[\p{L}\p{N}\p{M}\p{S}][\p{L}\p{N}\p{M}\p{S} -]*$/u;
const literalSensitive =
  /\b(?:code|password|pin|serial|identifier|variable|filename|token|case-sensitive)\b/iu;
const ignoredTerms = new Set(
  "the and for are was were has have not may can must with from that this within only allowed days day then under into you your will per about each than more less".split(
    " ",
  ),
);

function subjectKey(subject: string): string {
  // Standardize the article while preserving case in names and values.
  return subject.replace(/^(?:the|an?)\b(?=\s)/iu, (article) =>
    article.toLowerCase(),
  );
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

const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
function calendarDate(text: string) {
  const named = /^(\d{1,2}) ([a-z]+) (\d{4})$/iu.exec(text);
  const iso = named
    ? [named[3], months.indexOf(named[2].toLowerCase()) + 1, named[1]]
        .map((n) => String(n).padStart(2, "0"))
        .join("-")
    : text;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return;
  const d = new Date(iso);
  if (Number.isFinite(d.getTime()) && d.toISOString().startsWith(iso))
    return iso;
}

function parseFact(text: string): Fact | null {
  const body = statement(text)
    .replace(/\s+/gu, " ")
    .replace(/\bcan['’]t\b/giu, "cannot")
    .replace(/\bdoesn['’]t\b/giu, "does not");
  const range =
    /^(.+?) is (\d+(?:\.\d+)?)(?:–| to )(\d+(?:\.\d+)?) ([a-zA-Z]+)$/u.exec(
      body,
    );
  if (
    range &&
    scalarProperty.test(range[1]) &&
    simpleName(range[1]) &&
    !directive.test(body)
  ) {
    const low = parseQuantity(range[2] + " " + range[4]);
    const high = parseQuantity(range[3] + " " + range[4]);
    if (low && high && low.value <= high.value)
      return {
        kind: "range",
        key: subjectKey(range[1]),
        low: low.value,
        high: high.value,
        unit: low.unit,
      };
  }
  if (
    directive.test(body) ||
    unsupportedSyntax.test(body.replace(/!$/u, "")) ||
    isCompound(body)
  )
    return null;

  const dated = /^(.+?) (starts|ends|expires|opens|closes) on (.+)$/u.exec(
    body,
  );
  if (dated && simpleName(dated[1])) {
    const date = calendarDate(dated[3]);
    if (date)
      return { kind: "date", key: subjectKey(dated[1]) + " " + dated[2], date };
  }
  const sequence = /^(.+?) (may|can) (.+?) (only after|before) (.+)$/u.exec(
    body,
  );
  if (
    sequence &&
    simpleName(sequence[1]) &&
    permissionAction.test(sequence[3]) &&
    simpleName(sequence[3]) &&
    !actionQualifier.test(sequence[3]) &&
    simpleName(sequence[5]) &&
    !actionQualifier.test(sequence[5])
  )
    return {
      kind: "sequence",
      key:
        subjectKey(sequence[1]) +
        ":" +
        sequence[2] +
        ":" +
        sequence[3] +
        ":" +
        sequence[5],
      order: sequence[4] === "before" ? "before" : "only after",
    };

  const age = /^(.*?) is (\d{1,3}) years? old$/iu.exec(body);
  if (age && simpleName(age[1]))
    return {
      kind: "scalar",
      key: `${age[1]}:age`,
      ...quantity(age[2], "year"),
    };

  const residence =
    /^(.*?) (lives?|resides?|does not live|does not reside) in (.+)$/iu.exec(
      body,
    );
  if (
    residence &&
    simpleName(residence[1]) &&
    simpleName(residence[3]) &&
    !actionQualifier.test(residence[3])
  )
    return {
      kind: "residence",
      key: `${residence[1]}:${residence[3]}`,
      negative: /^does not /iu.test(residence[2]),
    };

  const description =
    /^(.*?) (is|are) (not )?((?:an? )?[\p{L}]+(?: [\p{L}]+)?)!?$/iu.exec(body);

  // Separate grammar keywords from the literal subject, action and condition.
  const permission =
    /^(.*?)(?<!\s)\s+((?:is|are)\s+(?:not\s+)?allowed|must(?: not)?|may\s+not|may|cannot|can)(?:\s+(.+))?$/iu.exec(
      body,
    );
  if (permission) {
    const [, subject, verbText, tail = ""] = permission;
    if (!simpleName(subject)) return null;
    const verb = verbText.toLowerCase().replace(/\s+/gu, " ");
    const copula = /^(?:is|are) /u.test(verb);
    const family = copula
      ? verb.split(" ")[0] + " allowed"
      : verb.startsWith("must")
        ? "must"
        : verb.startsWith("may")
          ? "may"
          : "can";
    const [action, condition = "", extra] = (" " + tail).split(
      /(?<!\s)\s+if\s+/iu,
    );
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
        ? `${subjectKey(subject)} ${family}`
        : `${subjectKey(subject)} ${family} ${actionText}`,
      condition: [
        within?.[3] && "of " + within[3],
        condition && "if " + condition,
      ]
        .filter(Boolean)
        .join(" "),
      negative: /\bnot\b|cannot/u.test(verb),
      window: within ? quantity(within[1], within[2].toLowerCase()) : null,
    };
  }

  const scalar = /^(.+?)(?<!\s)\s+(is|costs?|weighs?|lasts?)\s+(.+)$/iu.exec(
    body,
  );
  if (
    scalar &&
    simpleName(scalar[1]) &&
    (scalar[2].toLowerCase() !== "is" || scalarProperty.test(scalar[1]))
  ) {
    const bound = /^(at least|at most|less than|more than) /u.exec(
      scalar[3],
    )?.[1] as Bound | undefined;
    const measured = parseQuantity(
      bound ? scalar[3].slice(bound.length + 1) : scalar[3],
    );
    const verb = scalar[2].toLowerCase();
    const property =
      verb === "is"
        ? ""
        : verb.startsWith("cost")
          ? " cost"
          : verb.startsWith("last")
            ? " duration"
            : " weight";
    if (measured)
      return {
        kind: "scalar",
        key: subjectKey(scalar[1]) + property,
        bound,
        ...(property === " duration" ||
        /\b(?:duration|lifetime)$/u.test(scalar[1])
          ? elapsed(measured)
          : measured),
      };
  }

  const provision = /^(.+?) (?:receives?|gets?) (.+)$/u.exec(body);
  if (
    provision &&
    simpleName(provision[1]) &&
    simpleName(provision[2]) &&
    !actionQualifier.test(provision[2]) &&
    !/\bto\b/iu.test(provision[2])
  ) {
    return { kind: "provision", key: body };
  }
  const contains = /^(.+?) (contains?|includes?|offers?|provides?) (.+)$/u.exec(
    body,
  );
  if (
    contains &&
    simpleName(contains[1]) &&
    simpleName(contains[3]) &&
    !actionQualifier.test(contains[3])
  ) {
    return {
      kind: "provision",
      key: `${subjectKey(contains[1])}:${contains[2].toLowerCase()}:${contains[3]}`,
    };
  }
  if (
    description &&
    simpleName(description[1]) &&
    simpleName(description[4]) &&
    !literalSensitive.test(body) &&
    !actionQualifier.test(description[4]) &&
    !/\b(?:probably|never|always|still|allegedly)\b/iu.test(description[4])
  ) {
    const subject = subjectKey(description[1]);
    return {
      kind: "description",
      subject,
      key: `${subject}:${description[2].toLowerCase()}:${description[4]}`,
      negative: Boolean(description[3]),
    };
  }
  return null;
}

export function parsePassage(span: TextSpan): ParsedPassage[] {
  if (!isCompound(span.text)) return [{ span, fact: parseFact(span.text) }];

  // Preserve the whole source sentence as proof of each named list member.
  const list = sharedObjectClaims(span);
  if (list.length) {
    const facts = list.map((item) =>
      parseFact(item.hypothesis ?? item.span.text),
    );
    if (facts.every((f) => f?.kind === "provision"))
      return [
        {
          span,
          fact: {
            kind: "provision",
            key: span.text,
            list: facts.map((f) => f.key),
          },
        },
      ];
  }
  const parsed = clauses(span).map((span) => ({
    span,
    fact: parseFact(span.text),
  }));
  // A condition or window on one clause might also govern the other clauses.
  const independent = parsed.every(
    ({ fact }) =>
      fact !== null &&
      fact.kind !== "sequence" &&
      fact.kind !== "date" &&
      (fact.kind !== "permission" || (!fact.condition && fact.window === null)),
  );
  return independent ? parsed : [{ span, fact: null }];
}

export function terms(text: string): Set<string> {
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
    !body.includes(",") &&
    !contextual.test(body) &&
    !dependentSubject.test(body) &&
    !scopedPrefix.test(body) &&
    !isCompound(body) &&
    !directive.test(body) &&
    !/^\p{L}+ly\b/iu.test(body)
  );
}

export function isScopeMarker(text: string): boolean {
  const body = statement(text).replace(/:$/u, "");
  return (
    !plainVerb.test(body) &&
    !/\b(?:may|can|cannot)\b/iu.test(body) &&
    (text.endsWith(":") ||
      (name.test(body) &&
        (scopedPrefix.test(body) ||
          /^(?:if|unless|only for)\b|\bonly$/iu.test(body))))
  );
}

export function preparePassage(
  { span, fact }: ParsedPassage,
  { sourceId, page }: SourceText,
  incomplete = false,
) {
  const body = statement(span.text);
  const standalone = isStandalone(span.text);
  const evidence: Evidence = {
    sourceId,
    ...(page === undefined ? {} : { page }),
    passageId:
      page === undefined && sourceId === "reference"
        ? `reference:${span.start}`
        : JSON.stringify([sourceId, page ?? null, span.start]),
    quote: span.text,
    start: span.start,
    end: span.end,
  };
  return {
    body,
    fact: incomplete ? null : fact,
    incomplete,
    evidence,
    terms: terms(body),
    // An unresolved modifier, heading, or pronoun can constrain a fact elsewhere.
    context:
      incomplete ||
      (!fact &&
        (contextual.test(body) ||
          dependentSubject.test(body) ||
          isScopeMarker(span.text) ||
          (!standalone &&
            !isNonFactual(span.text) &&
            !/[.!?]$/u.test(span.text)))),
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
    !fact.key.includes(" must ") &&
    !fact.negative &&
    !fact.condition &&
    fact.window === null
  );
}

function absenceKind(fact: Fact | null) {
  if (fact?.kind === "provision") return fact.kind;
  if (
    fact?.kind === "permission" &&
    !fact.key.includes(" must ") &&
    !fact.negative &&
    !fact.condition &&
    fact.window !== null
  )
    return fact.kind;
  return null;
}

function compare(claim: Fact | null, source: Fact | null): Proof | null {
  if (
    claim?.kind === "scalar" &&
    !claim.bound &&
    source?.kind === "range" &&
    claim.key === source.key &&
    claim.unit === source.unit
  )
    return claim.value < source.low || claim.value > source.high
      ? "quantity-conflict"
      : null;
  if (
    claim?.kind === "provision" &&
    source?.kind === "provision" &&
    !claim.list &&
    (claim.key === source.key || source.list?.includes(claim.key))
  )
    return "exact-fact";
  if (
    !claim ||
    !source ||
    claim.kind !== source.kind ||
    claim.key !== source.key
  )
    return null;
  if (claim.kind === "date" && source.kind === "date")
    return claim.date === source.date ? "exact-fact" : "explicit-opposite";
  if (claim.kind === "sequence" && source.kind === "sequence")
    return claim.order === source.order ? "exact-fact" : "explicit-opposite";
  if (
    claim.kind === "scalar" &&
    source.kind === "scalar" &&
    claim.unit === source.unit
  ) {
    if (claim.bound || source.bound) {
      if (claim.bound === source.bound && claim.value === source.value)
        return "comparable-quantity";
      // Only disjoint intervals prove a contradiction. Touching inclusive bounds overlap.
      const disjoint = (a: typeof claim, b: typeof source) =>
        a.bound !== "at least" &&
        a.bound !== "more than" &&
        b.bound !== "at most" &&
        b.bound !== "less than" &&
        (a.value < b.value ||
          (a.value === b.value &&
            (a.bound === "less than" || b.bound === "more than")));
      return disjoint(claim, source) || disjoint(source, claim)
        ? "quantity-conflict"
        : null;
    }
    return claim.value === source.value
      ? "comparable-quantity"
      : "quantity-conflict";
  }
  if (
    (claim.kind === "description" && source.kind === "description") ||
    (claim.kind === "residence" && source.kind === "residence")
  )
    return claim.negative === source.negative
      ? "exact-fact"
      : "explicit-opposite";
  if (
    claim.kind === "permission" &&
    source.kind === "permission" &&
    claim.condition === source.condition
  ) {
    const { window: claimWindow } = claim;
    const { window: sourceWindow } = source;
    if (claimWindow?.unit !== sourceWindow?.unit) return null;
    if (claimWindow?.value === sourceWindow?.value) {
      if (claim.negative !== source.negative) return "explicit-opposite";
      return claimWindow === null ? "exact-fact" : "comparable-quantity";
    }
    if (
      claimWindow &&
      sourceWindow &&
      !claim.negative &&
      !source.negative &&
      claimWindow.value > sourceWindow.value
    )
      return "quantity-conflict";
  }
  return null;
}

const proofReasons: Record<Proof, string> = {
  "exact-fact": "The reference states the same fact with the same scope.",
  "comparable-quantity":
    "The reference gives an equivalent quantity for the same fact and conditions.",
  "quantity-conflict":
    "The reference gives an incompatible quantity or limit for the same fact, unit and conditions.",
  "explicit-opposite":
    "The reference explicitly states the opposite under the same conditions.",
};

function exactMatch(a: string, b: string) {
  if (a === b) return true;
  if (/\p{Ll}\p{Lu}/u.test(a + " " + b)) return false;
  if (literalSensitive.test(a) || literalSensitive.test(b)) return false;
  const space = (text: string) => text.replace(/\s+/gu, " ");
  if (space(a) === space(b)) return true;
  // Fold capitalization only for uncomplicated alphabetic statements.
  const simple = (text: string) => space(text).replace(/!$/u, "");
  const first = simple(a);
  const second = simple(b);
  const plain = /^[\p{L}\p{M} ]+$/u;
  if (!plain.test(first) || !plain.test(second)) return false;
  if (first.toUpperCase() === first || second.toUpperCase() === second)
    return first.toLowerCase() === second.toLowerCase();
  return (
    first[0].toLowerCase() + first.slice(1) ===
    second[0].toLowerCase() + second.slice(1)
  );
}

function independentFacts(claim: Fact | null, source: Fact | null) {
  const family = (fact: Fact | null) =>
    fact?.kind === "residence" || fact?.kind === "description"
      ? fact.kind
      : fact?.kind === "scalar" && fact.key.endsWith(":age")
        ? "age"
        : undefined;
  const a = family(claim);
  const b = family(source);
  return a !== undefined && b !== undefined && a !== b;
}

function permissionSeparateFromQuantity(fact: Fact | null, passage: Passage) {
  return (
    fact?.kind === "scalar" &&
    /\b(?:cost|price|fee|deposit)$/iu.test(fact.key) &&
    !passage.context &&
    !isCompound(passage.body) &&
    /^.+?\s+(?:can|may)\s+\p{L}/iu.test(passage.body) &&
    !/[\p{N}\p{Sc}%]|\b(?:costs?|prices?|fees?|charges?|free|pay|tax|discount|limit|up to|at least|at most)\b/iu.test(
      passage.body,
    )
  );
}

function mayDescribeSameFact(fact: Fact | null, passage: Passage) {
  if (fact?.kind === "scalar" && passage.fact?.kind === "scalar") {
    const direction = /\b(north|south|east|west)\b/iu;
    const a = direction.exec(fact.key)?.[1];
    const b = direction.exec(passage.fact.key)?.[1];
    if (a && b && a.toLowerCase() !== b.toLowerCase()) return false;
  }
  // Open memberships can coexist. Unparsed exceptions remain in play.
  if (
    fact?.kind === "provision" &&
    passage.fact?.kind === "provision" &&
    /:(?:contains?|includes?):/u.test(fact.key) &&
    /:(?:contains?|includes?):/u.test(passage.fact.key) &&
    !/\b(?:exactly|solely|entirely|just|nothing|maximum|single|one|either)\b|\d/iu.test(
      fact.key + " " + passage.body,
    )
  )
    return false;
  if (independentFacts(fact, passage.fact)) return false;
  if (permissionSeparateFromQuantity(fact, passage)) return false;
  if (fact?.kind !== "scalar") return true;
  // A shared topic word cannot identify the measured object or property.
  // Keep implicit values and unparsed quantities about the same subject in play.
  const key = [...terms(fact.key)];
  return (
    key.length < 2 ||
    key.filter((word) => passage.terms.has(word)).length >= key.length - 1
  );
}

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
  const exactEligible = fact !== null || isStandalone(text.replace(/!$/u, "."));
  const claimTerms = terms(body);
  let support: { evidence: Evidence; rule: Proof } | undefined;
  let conflict: { passage: Passage; rule: Proof } | undefined;
  let conflictingSource: Evidence | undefined;
  const related: Evidence[] = [];
  const kind = absenceKind(fact);
  let absent = kind !== null;

  for (const passage of reference) {
    const proof =
      !passage.incomplete && exactEligible && exactMatch(body, passage.body)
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
        (sharesTopic(claimTerms, passage.terms) &&
          mayDescribeSameFact(fact, passage)) ||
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
    const value = /\d+(?:[,.]\d+)*/gu;
    const actual = proof.evidence.quote.match(value);
    const stated = text.match(value);
    const reason =
      proof.rule === "quantity-conflict" &&
      actual?.length === 1 &&
      stated?.length === 1
        ? `The source gives ${actual[0]}, while the answer gives ${stated[0]}.`
        : proofReasons[proof.rule];
    return finding(support ? "supported" : "contradicted", proof.rule, reason, [
      proof.evidence,
    ]);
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
