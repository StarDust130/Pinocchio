import Link from "next/link";

const modes = [
  {
    id: "quick",
    name: "Quick",
    icon: "⚡",
    status: "Available",
    intro: "Checks whether claims match the reference using local rules.",
    steps: [
      "Split the answer into claims",
      "Check the reference",
      "Show verdicts and quotes",
    ],
    use: "Check clear policy statements, quantities, and direct contradictions.",
    limit: "Rewording and hidden exceptions can leave a claim marked Not sure.",
    privacy:
      "Runs in your browser. Your text stays on your device and there’s no per-check charge.",
    source: "Returns are allowed within 30 days.",
    answer: "Returns are allowed within 60 days.",
    output: "Doesn’t match. Quick quotes the 30-day limit.",
  },
  {
    id: "semantic",
    name: "Semantic",
    icon: "🧠",
    status: "Available · Local model",
    intro:
      "Checks differently worded claims with Quick’s rules and a local language model.",
    steps: [
      "Check with rules",
      "Find relevant passages",
      "Compare their meaning",
      "Show evidence or ask for review",
    ],
    use: "Check an answer that paraphrases the source.",
    limit:
      "The model can misread a paraphrase, and word-based search can miss relevant passages. Semantic leaves unclear conditions and quantities for review.",
    privacy:
      "First setup asks before downloading about 123 MB (95.9 MB for the model and up to 27 MB for the runtime). Your browser can cache the files. Documents and answers stay on your device, and checks have no per-check API cost.",
    source: "The lobby contains an oak chair.",
    answer: "The lobby contains furniture.",
    output: "Matches. The local model cites the sentence about the oak chair.",
  },
  {
    id: "deep",
    name: "Deep",
    icon: "🔬",
    status: "Local preview",
    intro:
      "Investigate harder claims where several passages may matter.",
    steps: [
      "Read small references in full or search a prepared index",
      "Check the claims with Gemini after cloud consent",
      "Verify returned quotes against the source",
    ],
    use: "Review a claim that depends on an exception or detail from another section.",
    limit:
      "Missing passages or a mistaken model judgment can still leave the claim unresolved.",
    privacy:
      "With consent, Gemini via Vercel AI Gateway receives the answer and source text. For hybrid search, Cloudflare Workers AI receives document chunks and answer-derived queries. Optional index storage stays in your browser.",
    source: "Weekend parking is free. Event-day parking costs $10.",
    answer: "Parking is free every weekend, even on event days.",
    output:
      "Doesn’t match. Event-day parking costs $10.",
  },
] as const;

export default function Docs() {
  return (
    <main id="main" className="notebook-main docs-page">
      <p className="kicker">Pinocchio / Docs</p>
      <h1>Reading the evidence.</h1>
      <p>
        Pinocchio checks the claims in an AI answer against the reference
        material you provide. Your sources and answer stay in your browser.
      </p>
      <section
        id="benchmark"
        className="mode-doc"
        aria-labelledby="benchmark-guide"
      >
        <header>
          <h2 id="benchmark-guide">📊 How Benchmark Lab scores the checker</h2>
        </header>
        <p>
          Groundedness counts the claims a checker supports in one answer.
          Benchmark accuracy counts the verdicts that agree with the gold labels
          across a set of tests, including missing claims in the denominator.
        </p>
        <p>
          End-to-end runs start with a complete answer. Standalone runs give
          each prepared claim straight to the verifier. Correctly detecting a
          contradiction or genuine uncertainty counts as a pass.
        </p>
        <p>
          The examples and gold labels are synthetic and AI-authored. They still
          need human review. Held-out cases stay separate from the cases we use
          to improve the engines. The saved report ran on Node CPU. New local
          runs use your browser, including WASM for Semantic.
        </p>
        <Link href="/benchmark">Open Benchmark Lab ↗</Link>
      </section>
      <section id="modes" className="mode-docs" aria-labelledby="modes-title">
        <h2 id="modes-title">How it works</h2>
        <nav aria-label="Jump to an evaluation mode">
          {modes.map(({ id, name, icon }) => (
            <a key={id} href={`#${id}`}>
              <span aria-hidden="true">{icon}</span> {name}
            </a>
          ))}
        </nav>
        {modes.map((mode) => (
          <section
            key={mode.id}
            id={mode.id}
            className="mode-doc"
            aria-labelledby={`${mode.id}-title`}
          >
            <header>
              <h3 id={`${mode.id}-title`}>
                <span aria-hidden="true">{mode.icon}</span> {mode.name}
              </h3>
              <span className="mode-status" data-available={mode.id !== "deep"}>
                {mode.status}
              </span>
            </header>
            <p>{mode.intro}</p>
            <ol className="mode-flow" aria-label={`${mode.name} workflow`}>
              {mode.steps.map((step, index) => (
                <li key={step}>
                  {index > 0 && <span aria-hidden="true">→</span>}
                  {step}
                </li>
              ))}
            </ol>
            <dl>
              <dt>When to use it</dt>
              <dd>{mode.use}</dd>
              <dt>Where it fails</dt>
              <dd>{mode.limit}</dd>
              <dt>Privacy and cost</dt>
              <dd>{mode.privacy}</dd>
            </dl>
            <figure className="mode-example">
              <figcaption>
                {mode.id === "deep"
                  ? "Illustrative example · upcoming"
                  : `Verified ${mode.name} example`}
              </figcaption>
              <dl>
                <dt>Reference</dt>
                <dd>{mode.source}</dd>
                <dt>AI answer</dt>
                <dd>{mode.answer}</dd>
                <dt>Result</dt>
                <dd>{mode.output}</dd>
              </dl>
            </figure>
          </section>
        ))}
      </section>
      <h2>Where this can help</h2>
      <p>
        These synthetic examples are inspired by{" "}
        <a href="https://frty2.ai/">frty2</a> products. They run in Pinocchio’s
        playground and do not use or describe frty2’s systems.
      </p>
      <dl>
        <dt>💬 WAWM · AI assistants</dt>
        <dd>Support policy → customer reply → check refunds and benefits.</dd>
        <dt>🎓 Academy · AI tutoring</dt>
        <dd>Lesson → tutor explanation → spot misconceptions.</dd>
        <dt>🦺 Assure · Inspection</dt>
        <dd>
          Written inspection notes → summary → check observations and
          requirements.
        </dd>
      </dl>
      <h2>Bring your sources</h2>
      <p>
        Paste text or add up to five UTF-8 TXT or text-based PDF files. Each
        file can be up to 10 MB. The workspace accepts up to 50 PDF pages and
        50,000 source characters together, plus a 5,000-character answer. PDF
        previews show extracted text and its page number. Scanned and partially
        scanned PDFs require a text copy.
      </p>
      <h2>Read each verdict</h2>
      <dl>
        <dt>Matches</dt>
        <dd>The check found source evidence supporting the claim.</dd>
        <dt>Doesn’t match</dt>
        <dd>The check found evidence that conflicts with the claim.</dd>
        <dt>No proof found</dt>
        <dd>The provided text lacks support within Quick’s rules.</dd>
        <dt>Not sure</dt>
        <dd>
          The check could not resolve the claim. Review its context and
          evidence.
        </dd>
      </dl>
      <p>
        The verified match percentage counts supported claims out of all claims
        the evaluator extracted. At 0%, the evaluator verified zero matches.
        Answers without factual claims show N/A.
      </p>
      <h2>Inspect and export</h2>
      <p>
        Select a highlighted claim to inspect its reason, source, and exact
        passage. Download JSON to keep the report and its source addresses.
        Workspace content stays in memory for the current page.
      </p>
      <p>
        In Semantic, each claim shows whether rules or the local model made the
        finding. Technical details show model scores for each comparison. The
        scores can be wrong and are separate from the verified match percentage.
        If local setup fails, you can retry or run Quick immediately.
      </p>
      <Link className="primary-button" href="/">
        Open the playground
      </Link>
    </main>
  );
}
