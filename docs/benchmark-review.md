# Reviewing Wooden Notebook v2

Open [Review the labels](http://127.0.0.1:3000/benchmark/review) after starting the app. This draft is separate from the frozen v1 cases and published measurements. All **63 claims in 30 scenarios** start pending. No v2 scores are published.

1. Read the full answer and numbered sources. The highlighted text is the original claim span. Check the standalone wording for lost qualifiers and expand any long register to inspect the full text.
2. Check the expected verdict, rationale and selected passages. Each set needs every selected passage. If two passages independently prove the same verdict, put them in separate sets. Unsupported claims can have no proof. Record a reason for any correction.
3. Enter your name and choose **Mark reviewed** or **Dispute**. The app records the current UTC date. Editing reopens a decision. If the claim split or source itself is wrong, dispute it and revise the draft as a new version before approval. Original text and offsets are immutable in review files.
4. Choose **Export review** before leaving the page. **Import** replaces the current decisions after confirmation. Files stay local and contain the reviewer name. Import checks the draft SHA-256, ordered claim IDs, allowed fields, dates and passage IDs. These checks cannot establish reviewer identity. Verify imported decisions yourself.
5. Check for paraphrased overlap and resolve every dispute. **Freeze dataset** requires all claims reviewed and personal confirmation. Keep both the decision file and the frozen export. The latter includes the original sources, half-open UTF-16 spans, proof sets, authoring details and review metadata. Its version includes a digest of the reviewed cases. A correction produces another version. Preserve previous exports.

## Scope and provenance

All sources are original, fictional records. The [draft](../datasets/benchmark-v2.ts) records two batches of direct GPT-6 Codex responses to supplied sources, generated before assigning their labels. The 14 answers include six held-out responses. The exact model build and sampling parameters were unavailable in this session. The same model also authored the fixtures and provisional labels, so human adjudication is essential. Nine more answers are synthetic examples and seven are deliberate adversarial examples. No paid generation endpoint was called.

Development and validation have six distinct families each. The remaining 18 families form the proposed held-out set. The [integrity tests](../tests/benchmark-review.test.ts) check duplicates and near-duplicates using case-insensitive word-set Jaccard similarity of at least 0.8 against prior fixtures and each other. This screen misses semantic paraphrases. Review topics and rewritten rules by hand. If an error affects engine development, move that family to diagnostics and create a fresh held-out version.

The common input-size subset has 29 scenarios. The shuttle log exceeds Quick and Semantic’s 50,000-character limit and is marked Deep only. Report eligibility and actual completion separately for any future comparison. No engine runs on the review page. The exported v2 dataset still needs an approved scoring integration before a live comparison.

The [v2 evidence helper](../src/benchmark/review.ts) requires a matching verdict and original source coordinates. It accepts any complete approved set, treats a subset missing required passages as incomplete, rejects invented source slices and sends unfamiliar valid spans for adjudication. A broad excerpt containing a gold sentence can introduce extra scope and is not automatically accepted. The historical v1 runner retains its original strict scoring.

Run `npm test -- tests/benchmark-review.test.ts` for integrity and freeze checks. After building, use `npm run test:e2e -- e2e/benchmark-review.browser.ts` to exercise the local review round trip.
