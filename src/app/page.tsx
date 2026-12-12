"use client";

import { useState } from "react";
import { evaluate, INPUT_LIMITS, type EvaluationResult } from "@/engine";
import examples from "../../datasets/examples.json";

export default function Home() {
  const [reference, setReference] = useState(examples[2].reference);
  const [answer, setAnswer] = useState(examples[2].answer);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState("");

  function clearEvaluation() {
    setError("");
    setResult(null);
  }

  function run() {
    clearEvaluation();
    try {
      setResult(evaluate({ reference, answer }));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Evaluation failed.");
    }
  }

  const score = result?.groundedness;
  const displayedScore =
    score == null
      ? "N/A"
      : score > 0 && score < 0.001
        ? "<0.1%"
        : `${score === 1 ? 100 : Math.min(99.9, Math.round(score * 1000) / 10)}%`;

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="mb-3 text-4xl font-semibold tracking-tight">Pinocchio</h1>
      <p className="mb-8 text-stone-600">
        Check whether an AI answer is supported by a reference document.
      </p>
      <div
        className="mb-5 flex flex-wrap gap-2"
        role="group"
        aria-label="Examples"
      >
        {examples.map((example) => (
          <button
            key={example.id}
            className="rounded-full border border-stone-300 px-4 py-2 text-sm capitalize"
            onClick={() => {
              setReference(example.reference);
              setAnswer(example.answer);
              clearEvaluation();
            }}
          >
            {example.id}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-medium">
          Reference document
          <textarea
            className="min-h-48 rounded-lg border border-stone-300 bg-white p-4 font-normal"
            aria-describedby="reference-limit"
            value={reference}
            onChange={(event) => {
              setReference(event.target.value);
              clearEvaluation();
            }}
          />
          <span id="reference-limit" className="text-stone-600">
            {INPUT_LIMITS.reference.toLocaleString("en-US")} character limit
          </span>
        </label>
        <label className="grid gap-2 text-sm font-medium">
          AI answer
          <textarea
            className="min-h-48 rounded-lg border border-stone-300 bg-white p-4 font-normal"
            aria-describedby="answer-limit"
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value);
              clearEvaluation();
            }}
          />
          <span id="answer-limit" className="text-stone-600">
            {INPUT_LIMITS.answer.toLocaleString("en-US")} character limit
          </span>
        </label>
      </div>
      <div className="my-5 flex items-center justify-between gap-3">
        <span className="text-sm text-stone-600">Quick · Local rules</span>
        <button
          className="rounded-lg bg-stone-900 px-5 py-3 text-sm font-semibold text-white"
          onClick={run}
        >
          Evaluate answer
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      <div role="status">
        {result && (
          <div className="grid gap-1 border-t border-stone-300 pt-6">
            <h2 className="text-xl font-semibold">
              Verified groundedness · {displayedScore}
            </h2>
            {result.claims.length > 0 && (
              <p className="text-sm text-stone-600">
                {result.counts.supported} supported ·{" "}
                {result.counts.contradicted} contradicted ·{" "}
                {result.counts.unsupported} unsupported ·{" "}
                {result.counts.uncertain} uncertain
              </p>
            )}
          </div>
        )}
      </div>
      {result && (
        <section aria-label="Claim results" className="mt-3 grid gap-3">
          <ul className="grid gap-1 text-sm text-stone-600">
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          {result.claims.map((claim) => (
            <article
              key={claim.start}
              className="min-w-0 rounded-lg border border-stone-300 bg-white p-4"
            >
              <h3 className="mb-2 text-sm font-semibold capitalize">
                {claim.verdict}
              </h3>
              <p className="whitespace-pre-wrap break-words font-medium">
                {claim.text}
              </p>
              <p className="mt-2 text-sm text-stone-600">{claim.reason}</p>
              {claim.evidence.map((evidence) => (
                <figure
                  key={evidence.passageId}
                  className="mt-3 border-l-2 border-stone-400 pl-3 text-sm"
                >
                  <figcaption className="mb-1 text-stone-600">
                    Reference evidence
                  </figcaption>
                  <blockquote className="whitespace-pre-wrap break-words">
                    {evidence.quote}
                  </blockquote>
                </figure>
              ))}
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
