# Quick verification scope and limitations

## Deep local release limits

- Deep uses stable statement and citation IDs. Whole compound statements stay together so the judge must account for every material part. Independent atomic decomposition and semantic citation verification remain unvalidated.
- Large references use selected passages and remain under operational review. A sparse PDF text layer can trigger a warning. Multi-column reading order, tables, implicit exclusions and image-only content still need human review.
- WAWM has a verified vector artifact. Academy and Assure have keyword indexes while Gateway embedding requests are rate limited. Deep smoke checks are separate from an independently labeled accuracy benchmark.
- Public inference remains closed. Local request limits do not replace durable rate and spend controls.

## Quick rules

- Quick targets short English statements and policies. Parsed rules accept spacing around grammar keywords and quantities, and case variations in recognized keywords, initial articles and currency codes. Exact matching preserves case, internal whitespace, and punctuation apart from an optional final period. Original claim and evidence text and offsets are preserved. A matching quote can still overlook an exception expressed through unfamiliar wording, an implicit heading, or a cross-reference.
- Simple permission rules recognize explicit opposites in the same wording and scope, including a literal trailing `if` condition. Modal comparisons are limited to a small set of common action verbs. Complex conditions, double negation, attribution, and indirect paraphrases may be unresolved. Restriction cues can also flag context that ultimately turns out to be irrelevant.
- Numeric comparisons require the same named property and scope. Quick parses English-style comma grouping and decimal amounts and compares a bounded set of compatible units exactly. This includes days and weeks, minutes and hours, and supported metric mass, length and volume units. It keeps calendar months and years, days and hours, different currencies, and currency symbols and codes separate. Localized decimals, ranges, other unit conversions and more complex amounts may be unresolved. Quick treats a positive `allowed within` period as an upper bound and flags a longer same-scope claim. Shorter windows or different starting events remain uncertain.
- The unsupported rule is deliberately narrow. It covers a standalone positive time-window permission against a reference made entirely of unrelated standalone provisions, or the reverse. Provision wording is limited to simple statements using `receive` or `get`. The full reference must parse into the other rule type. Related vocabulary, unmatched sentence forms, or unresolved restrictions lead to uncertainty. Unsupported describes the supplied reference and this rule scope.
- Clause splitting covers independently parseable statements separated by `and` or a semicolon, and some affirmative lists that share a subject and verb. These can have a standalone hypothesis alongside the original text and offsets. Unresolved compounds stay in the report as single uncertain claims. Recognized answer scope headings and detached qualifiers can leave multiple claims uncertain. Line wraps, implied claims and unfamiliar layouts can still affect extraction.
- The report includes representative evidence. The verifier scans all passages within the input limits and uses original source slices. In ambiguous cases it may return contextual quotes to explain why it abstained.
- Verified groundedness is the supported share of extracted factual claims. An unresolved compound contributes one item. At 0%, Quick verified zero claims as supported. A contradicted claim has incompatible evidence, an unsupported claim lacks support within the narrow rule scope, and an uncertain claim needs review. The test fixtures establish specific behavior, and production accuracy is unmeasured.

A useful next improvement is to measure false support and abstention on a larger set of human-reviewed policies. Include genuine model answers and policies with cross-references and exceptions before expanding the rule set.

## Playground document limits

- The workspace accepts up to five UTF-8 TXT or text-based PDF files, 10 MB per file, 50 PDF pages in total, and 50,000 source characters across pasted text and uploads. The answer limit is 5,000 characters.
- A PDF with a textless page is rejected, including a partially scanned PDF or a text PDF with a blank page. A page with a partial text layer can still omit image-only content. OCR is unavailable. Password-protected files require an unlocked copy.
- PDF reading order comes from the extracted text. Multi-column layouts, tables, page headers, and clauses spanning pages can affect Quick’s interpretation. The evidence highlight marks the extracted text on a page.
- Relevance and completeness are unavailable. Exports include source provenance and cited excerpts. Workspace content lives in the current page.

## Semantic verification limits

The example library uses synthetic references and answers. Its independently written [target verdicts](../datasets/semantic-example-labels.json) describe the source facts. Actual scores may differ, especially when a sentence mixes several claims or a restriction is worded indirectly. Explicit permission to skip a mandatory step can be flagged when the actor, action and prerequisite match closely. Indirect or competing conditions still need review.

The [engineering audit](engineering-audit.md) records the before-and-after results on labeled development, validation, diagnostic and held-out cases. These small sets illustrate specific behavior. They do not establish overall accuracy.

- Semantic targets short English source passages and factual claims. It preserves Quick’s reliable verdicts and leaves recognized restrictions, conflicting findings and unresolved compounds for review. These safeguards still depend on the wording. Implicit exceptions, unfamiliar qualifiers, and conflicting facts that share little vocabulary can be missed.
- Semantic can check up to four distinct candidates per claim and 24 model comparisons per run, with a 30-second run timeout. It skips pairs over the model’s 512-token limit without truncating them. Broad topics, lengthy passages and multi-step reasoning often need human review.
- Semantic’s scores are the classifier’s outputs for individual comparisons. The decisive threshold remains 0.95, with relevant opposing evidence at or above 0.20 blocking acceptance. A single neutral score does not establish missing support in a longer or incomplete search. Semantic can report missing support after full coverage and consistent neutral readings about a new detail, or when a matching event appears only as a schedule.
- The first setup loads 95,904,560 bytes of DeBERTa Q8 model assets plus up to about 27 MB of ONNX WASM runtime assets. Browser storage can be unavailable or evicted, and the app may need to download files again. A single local worker can still use substantial memory. Quick remains available on devices that cannot load Semantic.
- Full source text and the answer stay in the browser. Hugging Face and the runtime CDN receive ordinary asset requests after consent. The optional browser test uses real downloads. Run it after a production build with `PINOCCHIO_REAL_MODEL=1 npm run test:e2e -- e2e/semantic.browser.ts`.

On a Ryzen 5 5500U Linux laptop, fresh Chromium setup through the production app took about 37–47 seconds, including network downloads. A setup using cached assets with external model and runtime requests blocked took about 3 seconds. The four short model checks in that run took 42–219 ms each, including playground overhead. A 16 ms page timer had a 16.5 ms 95th-percentile gap and a 125 ms maximum gap during setup and checks. Summed Chromium process RSS in a separate cold run rose from about 453 MiB to 1,332 MiB, including shared pages. Timing and memory can vary by browser and device.

The [eight validation examples](../datasets/semantic-validation.json) are separate from the browser smoke cases. Six matched their target verdicts in the local validation run. The model abstained on a ceramic mug versus a cup after scoring the pair as likely contradictory. The checker also abstained on a passenger count in people, which falls outside Quick’s parsed units. This small set informed the starting policy and does not establish overall accuracy.
