import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  Headset,
  GraduationCap,
  ClipboardCheck,
} from "lucide-react";
import { NotebookHeading } from "@/components/notebook/notebook-heading";
import { verdicts } from "@/components/notebook/result-view";
import { evaluate } from "@/engine";
import { Chapters, ClaimDemo } from "./guide";
import "./guide.css";

export const metadata: Metadata = {
  title: "Field guide · Pinocchio",
  description:
    "Try a claim, choose an evaluation mode and learn how to read evidence in Pinocchio.",
};

const modes = [
  {
    id: "quick",
    name: "Quick",
    icon: "⚡",
    status: "Local rules",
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
    status: "On-device model",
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
    status: "Local preview · Cloud",
    intro: "Investigate harder claims where several passages may matter.",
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
    output: "Doesn’t match. Event-day parking costs $10.",
  },
] as const;

const meanings = {
  supported: "The source supports this claim, including its conditions.",
  contradicted:
    "A passage conflicts with the claim. Check dates, numbers and exceptions.",
  unsupported:
    "The checker found no support for this claim in the supplied material.",
  uncertain:
    "The checker couldn’t settle the claim. Review the wording and surrounding context.",
};

export default function Docs() {
  const reference = "Returns are allowed within 30 days.";
  const examples = [
    reference,
    "Returns are allowed within 60 days.",
    "Customers receive free replacements.",
    "Returns are allowed within 30 days without a receipt.",
  ].map((answer) => ({ answer, result: evaluate({ reference, answer }) }));
  return (
    <main id="main" className="notebook-main guide">
      <NotebookHeading
        guide
        description="Learn how Pinocchio checks an AI answer, one claim at a time."
      />
      <div className="guide-layout">
        <Chapters />
        <article>
          <section id="start">
            <div className="guide-intro">
              <h2>Try a claim</h2>
              <Link href="/" className="guide-link">
                Open Playground <ArrowUpRight size={16} />
              </Link>
            </div>
            <p>
              One return policy, four possible answers. Pick a claim to see how
              Quick checks it.
            </p>
            <ClaimDemo examples={examples} reference={reference} />
          </section>
          <section id="modes">
            <h2>Choose an evaluation mode</h2>
            <p>
              Start with Quick for direct facts. Switch modes when the wording
              or the source gets more complex.
            </p>
            <div className="guide-modes">
              {modes.map((mode) => (
                <section id={mode.id} key={mode.id} className="guide-mode">
                  <header>
                    <span aria-hidden="true">{mode.icon}</span>
                    <h3>{mode.name}</h3>
                    <small>{mode.status}</small>
                  </header>
                  <p>{mode.intro}</p>
                  <details>
                    <summary>
                      How {mode.name} works <ChevronDown size={16} />
                    </summary>
                    <ol>
                      {mode.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <dl>
                      {[
                        ["Best for", mode.use],
                        ["Limitations", mode.limit],
                        ["Privacy & cost", mode.privacy],
                      ].map(([label, copy]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{copy}</dd>
                        </div>
                      ))}
                    </dl>
                    <figure>
                      <figcaption className="guide-label">
                        {mode.id === "deep"
                          ? "Illustrative example"
                          : mode.name + " example"}
                      </figcaption>
                      <p>{mode.source}</p>
                      <p>
                        <b>AI answer</b> · {mode.answer}
                      </p>
                      <p>
                        <b>Verdict</b> · {mode.output}
                      </p>
                    </figure>
                  </details>
                </section>
              ))}
            </div>
          </section>
          <section id="sources">
            <h2>Bring your sources</h2>
            <p>
              Paste a reference or drop up to five files into Playground. Each
              file can be up to 10 MB. The AI answer has a separate limit of
              5,000 characters.
            </p>
            <div className="guide-table">
              <table aria-label="Source limits by mode">
                <thead>
                  <tr>
                    <th scope="col">Input</th>
                    <th scope="col">Quick &amp; Semantic</th>
                    <th scope="col">Deep</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Files</th>
                    <td>TXT, PDF</td>
                    <td>TXT, PDF, Markdown</td>
                  </tr>
                  <tr>
                    <th scope="row">Source text</th>
                    <td>50,000 characters</td>
                    <td>600,000 characters</td>
                  </tr>
                  <tr>
                    <th scope="row">PDF pages</th>
                    <td>50 total</td>
                    <td>100 per file, 300 total</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              Use PDFs with selectable text. Quick and Semantic need a text copy
              of scanned pages. Deep flags partial extraction. Check the
              original page when a table, drawing or column affects the answer.
            </p>
          </section>
          <section id="verdicts">
            <h2>Read the verdicts</h2>
            <dl className="guide-verdicts">
              {Object.entries(verdicts).map(([key, { label, emoji }]) => (
                <div key={key} data-verdict={key}>
                  <dt>
                    <span aria-hidden="true">{emoji}</span> {label}
                  </dt>
                  <dd>{meanings[key as keyof typeof meanings]}</dd>
                </div>
              ))}
            </dl>
            <h3>Inspect and export</h3>
            <p>
              Select a highlighted claim in Playground to see its reason and any
              cited passages. For a PDF, open the citation to check the page.
              Download JSON to keep the report with its source locations.
            </p>
            <p>
              Semantic shows whether a rule or the model made the finding. Its
              comparison scores can be wrong. If setup fails, retry or switch to
              Quick.
            </p>
          </section>
          <section id="benchmark">
            <h2>How Benchmark Lab scores the checker</h2>
            <p>
              <b>Groundedness</b> measures the share of extracted claims the
              source supports. Three supported claims out of four give an answer
              75%. If there are no factual claims, the score is N/A.
            </p>
            <p>
              <b>Verdict accuracy</b> measures agreement with independently
              assigned labels. If the checker correctly flags the fourth claim
              as a contradiction, it can score 4 out of 4 on that same answer.
            </p>
            <p>
              End-to-end runs start with whole answers. Standalone runs check
              one prepared claim at a time. Missing claims and errors stay in
              the denominator. The current labels are AI-authored and await
              human review. Published runs use Node, while local browser runs
              use WASM for Semantic.
            </p>
            <Link href="/benchmark" className="guide-link">
              Open Benchmark Lab <ArrowUpRight size={16} />
            </Link>
          </section>
          <section id="examples">
            <h2>Where this can help</h2>
            <p>
              Try these synthetic scenarios in Playground. They draw inspiration
              from{" "}
              <a className="guide-link" href="https://frty2.ai/">
                frty2
              </a>{" "}
              products and use fictional data.
            </p>
            <div className="guide-use-cases">
              {[
                {
                  id: "refunds",
                  title: "WAWM",
                  icon: Headset,
                  text: "Check a support reply against a refund policy before promising a benefit.",
                  action: "Try the refund example",
                },
                {
                  id: "newton",
                  title: "Academy",
                  icon: GraduationCap,
                  text: "Compare a tutor’s explanation with the lesson to spot a misconception.",
                  action: "Try the tutoring example",
                },
                {
                  id: "safety",
                  title: "Assure",
                  icon: ClipboardCheck,
                  text: "Trace an inspection summary back to written observations and requirements.",
                  action: "Try the safety example",
                },
              ].map(({ id, title, icon: Icon, text, action }) => (
                <Link
                  key={id}
                  href={`/?example=${id}`}
                  className="guide-use-case"
                >
                  <span className="guide-use-icon">
                    <Icon size={21} aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{title}</strong>
                    <span>{text}</span>
                    <b>
                      {action} <ArrowUpRight size={15} aria-hidden="true" />
                    </b>
                  </span>
                </Link>
              ))}
            </div>
          </section>
          <section id="lessons">
            <h2>Lessons learned</h2>
            <p>
              Pinocchio began as a small, keyless claim checker. Each engine
              exposed a different reason an answer can sound grounded while
              depending on incomplete evidence.
            </p>
            <ol className="guide-lessons">
              <li>
                <h3>🪵 Keep the source visible</h3>
                <p>Quick made findings explainable through exact quotations. One sentence can still depend on an exception elsewhere. Evidence keeps its original document, page and offsets so readers can inspect that context.</p>
              </li>
              <li>
                <h3>🧠 Check meaning and scope</h3>
                <p>Semantic added an on-device model for paraphrases. Similar wording can still describe different people, quantities or obligations, so the surrounding rules and opposing evidence matter.</p>
              </li>
              <li>
                <h3>🔎 Give contrary evidence room</h3>
                <p>Deep sends short references in full. For longer documents it combines keyword search and embeddings, with room for amendments and exceptions. This bounds inference cost, while a retrieved result still covers only selected passages.</p>
              </li>
              <li>
                <h3>🛡️ Measure the remaining failures</h3>
                <p>From v1.2 to v1.3, Deep moved from 65 to 66 correct verdicts out of 72. False approvals fell from three to one, but a false contradiction appeared, three citation errors remained and tail latency increased. The labels are provisional and these cases informed development.</p>
              </li>
            </ol>
            <p>Scans, unusual page layouts and incomplete or ambiguous evidence can still require manual review. The saved reports preserve provider errors and the evidence behind each result.</p>
            <Link href="/benchmark" className="guide-link">
              Compare the measured runs <ArrowUpRight size={16} />
            </Link>
          </section>
          <section id="privacy">
            <h2>Where your data goes</h2>
            <p>
              <b>Quick and Semantic</b> check your text on this device. Semantic
              asks before downloading its model and runtime, about 123 MB in
              total. The browser can cache these files.
            </p>
            <p>
              <b>Deep</b> is available through an enabled local development
              server. With consent, it sends your answer and source text to
              Gemini through Vercel AI Gateway. Hybrid search also sends
              passages and queries to Cloudflare. Provider charges may apply.
            </p>
            <p>
              Playground keeps edits on the current page. Deep can remember
              indexes on this device if you opt in. Benchmark Lab stores its
              latest local report in the browser tab until you clear it or end
              the session.
            </p>
            <Link href="/" className="primary-button">
              Open Playground <ArrowRight size={17} />
            </Link>
          </section>
        </article>
      </div>
    </main>
  );
}
