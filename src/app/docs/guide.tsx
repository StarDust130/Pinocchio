"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChartColumn,
  FileText,
  Layers,
  ListChecks,
  ShieldCheck,
  Earth,
  Lightbulb,
} from "lucide-react";
import { Mascot, mascotState, noseScale } from "@/components/notebook/mascot";
import { verdicts } from "@/components/notebook/result-view";
import type { EvaluationResult } from "@/engine";

const chapters = [
  ["start", "Quick start", BookOpen],
  ["modes", "Evaluation modes", Layers],
  ["sources", "Sources", FileText],
  ["verdicts", "Verdicts & export", ListChecks],
  ["benchmark", "Benchmark Lab", ChartColumn],
  ["examples", "Use cases", Earth],
  ["lessons", "Lessons learned", Lightbulb],
  ["privacy", "Privacy", ShieldCheck],
] as const;

export function Chapters() {
  const [active, setActive] = useState<string>("start");
  useEffect(() => {
    const targets = chapters.map(([id]) => document.getElementById(id)!);
    function update() {
      const bottom =
        window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 2;
      const current = bottom
        ? targets.at(-1)
        : targets
            .filter((node) => node.getBoundingClientRect().top <= 120)
            .at(-1);
      setActive(current?.id ?? "start");
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <nav className="chapters" aria-label="Guide chapters">
      <label htmlFor="chapter" className="guide-label">
        On this page
      </label>
      <select
        id="chapter"
        value={active}
        onChange={(event) => {
          window.location.hash = event.target.value;
        }}
      >
        {chapters.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {chapters.map(([id, label, Icon]) => (
        <a
          key={id}
          href={"#" + id}
          aria-current={active === id ? "location" : undefined}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  );
}

export function ClaimDemo({
  reference,
  examples,
}: {
  reference: string;
  examples: { answer: string; result: EvaluationResult }[];
}) {
  const [selected, select] = useState(1);
  const { result } = examples[selected];
  const claim = result.claims[0];
  const { emoji, label } = verdicts[claim.verdict];
  return (
    <section className="guide-demo" aria-label="Try a claim">
      <div className="demo-reference">
        <span className="guide-label">
          <FileText size={15} />
          Reference
        </span>
        <blockquote>“{reference}”</blockquote>
      </div>
      <div className="demo-answers">
        <p className="guide-label">Choose an AI claim</p>
        {examples.map(({ answer }, index) => (
          <button
            type="button"
            key={answer}
            aria-pressed={selected === index}
            onClick={() => select(index)}
          >
            <span aria-hidden="true">{String.fromCharCode(65 + index)}</span>
            {answer}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div
        role="status"
        aria-atomic="true"
        className="demo-verdict"
        data-verdict={claim.verdict}
      >
        <div key={selected}>
          <Mascot
            state={mascotState(false, false, false, result)}
            scale={noseScale(result)}
          />
          <h3>
            <span aria-hidden="true">{emoji}</span>
            {label}
          </h3>
          <p>{claim.reason}</p>
        </div>
      </div>
    </section>
  );
}
