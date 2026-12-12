"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Download, Upload } from "lucide-react";
import { fingerprint, verdicts } from "@/benchmark/data";
import {
  decisionsFor,
  draft,
  freezeReview,
  parseReview,
  reviewVersion,
  type Decision,
} from "@/benchmark/review";
import styles from "./review.module.css";

const claims = draft.flatMap((item) =>
  item.claims.map((claim) => ({ item, claim })),
);
function download(name: string, value: unknown) {
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function ReviewDesk() {
  const [decisions, setDecisions] = useState(() => decisionsFor(draft));
  const [position, setPosition] = useState(0);
  const [reviewer, setReviewer] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useRef<HTMLOutputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { item, claim } = claims[position];
  const current = decisions[position];
  const completed = decisions.filter((d) => d.status === "reviewed").length;
  const byId = new Map(item.passages.map((p, i) => [p.passageId, i + 1]));

  function go(next: number) {
    setMessage("");
    setPosition(next);
  }
  function edit(patch: Partial<Decision>) {
    setMessage("");
    setDecisions((previous) =>
      previous.map((d, i) =>
        i === position
          ? { ...d, status: "pending", reviewer: "", date: "", ...patch }
          : d,
      ),
    );
  }
  async function act(
    action: "export" | "freeze" | "reviewed" | "disputed" | "import",
    file?: File,
  ) {
    if (busy) return;
    setBusy(true);
    try {
      const draftHash = await fingerprint(draft);
      if (action === "import") {
        if (!file || file.size > 1_000_000)
          throw Error("Select a review JSON file under 1 MB.");
        const value = parseReview(JSON.parse(await file.text()), draftHash);
        if (
          !window.confirm("Replace your current review with the selected file?")
        )
          return;
        setDecisions(value.decisions);
        go(0);
        setMessage("Review imported. Verify the decisions before approving.");
        return;
      }
      const next = [...decisions];
      if (action === "reviewed" || action === "disputed")
        next[position] = {
          ...current,
          status: action,
          reviewer,
          date: new Date().toISOString().slice(0, 10),
        };
      const review = parseReview(
        { version: reviewVersion, draftHash, decisions: next },
        draftHash,
      );
      if (action === "export") {
        download(reviewVersion, review);
        setMessage("Review exported. Import this file to resume.");
      } else if (action === "freeze") {
        if (
          !window.confirm(
            "I have personally reviewed every claim, checked the sources and splits, and approve freezing these labels.",
          )
        )
          return;
        const frozen = await freezeReview(review, true);
        download(frozen.version, frozen);
        setMessage(
          "Frozen dataset exported. Keep the review file for future corrections.",
        );
      } else {
        setDecisions(review.decisions);
        const nextPending = review.decisions.findIndex(
          (d, i) => i > position && d.status === "pending",
        );
        if (nextPending !== -1) go(nextPending);
        setMessage(`Claim ${position + 1} marked ${action}.`);
      }
    } catch (error) {
      setMessage(
        error instanceof SyntaxError
          ? "This is not valid JSON."
          : error instanceof Error
            ? error.message
            : "Could not process this review.",
      );
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        feedback.current?.scrollIntoView({ block: "nearest" }),
      );
    }
  }
  return (
    <main id="main" className={`notebook-main ${styles.desk}`}>
      <Link href="/benchmark">
        <ArrowLeft size={16} /> Benchmark Lab
      </Link>
      <header>
        <div>
          <h1>Review the labels</h1>
          <p>
            Wooden Notebook v2 · AI draft · {completed} of {claims.length}{" "}
            reviewed
          </p>
        </div>
        <div>
          <input
            type="file"
            hidden
            accept=".json"
            ref={picker}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void act("import", file);
            }}
          />
          <button disabled={busy} onClick={() => picker.current?.click()}>
            <Upload size={15} />
            Import
          </button>
          <button disabled={busy} onClick={() => act("export")}>
            <Download size={15} />
            Export review
          </button>
          <button
            disabled={busy || completed !== claims.length}
            onClick={() => act("freeze")}
          >
            Freeze dataset
          </button>
        </div>
      </header>
      <p>
        Export before leaving. Edits stay on this page until you download a
        review file.
      </p>
      <fieldset disabled={busy}>
        <nav aria-label="Select a claim">
          <button
            aria-label="Previous claim"
            disabled={!position}
            onClick={() => go(position - 1)}
          >
            <ArrowLeft size={17} />
          </button>
          <select
            aria-label="Claim"
            value={position}
            onChange={(e) => go(Number(e.target.value))}
          >
            {claims.map(({ item, claim }, i) => (
              <option value={i} key={claim.id}>
                {i + 1}. {item.title} · Claim {item.claims.indexOf(claim) + 1} ·{" "}
                {decisions[i].status}
              </option>
            ))}
          </select>
          <button
            aria-label="Next claim"
            disabled={position === claims.length - 1}
            onClick={() => go(position + 1)}
          >
            <ArrowRight size={17} />
          </button>
        </nav>
        <output ref={feedback} aria-live="polite">
          {message}
        </output>
        <div className={styles.columns}>
          <section>
            <p>
              {item.domain} · {item.suite} ·{" "}
              {item.capability === "common" ? "All engines" : "Deep only"}
            </p>
            <h2>{item.title}</h2>
            <h3>Answer · {item.provenance.kind}</h3>
            <blockquote>
              {item.answer.slice(0, claim.start)}
              <mark>{claim.text}</mark>
              {item.answer.slice(claim.end)}
            </blockquote>
            {item.sources.map((source, i) => (
              <div key={source.sourceId}>
                <h3>Source {i + 1}</h3>
                {item.passages
                  .filter((p) => p.sourceId === source.sourceId)
                  .map((p) => (
                    <div
                      key={p.passageId}
                      className={styles.passage}
                      data-selected={current.proofs
                        .flat()
                        .includes(p.passageId)}
                    >
                      <span>{byId.get(p.passageId)}</span>
                      {p.quote.length > 1000 ? (
                        <details>
                          <summary>Open full register</summary>
                          <pre>{p.quote}</pre>
                        </details>
                      ) : (
                        <div>{p.quote}</div>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </section>
          <section>
            <p>
              {current.status}
              {current.reviewer &&
                ` · ${current.reviewer} · ${current.date} UTC`}
            </p>
            <h2>Claim {position + 1}</h2>
            <strong>{claim.standalone}</strong>
            <label>
              Expected verdict
              <select
                value={current.verdict}
                onChange={(e) =>
                  edit({ verdict: e.target.value as Decision["verdict"] })
                }
              >
                {verdicts.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Rationale
              <textarea
                rows={2}
                maxLength={1500}
                value={current.explanation}
                onChange={(e) => edit({ explanation: e.target.value })}
              />
            </label>
            <h3>Evidence</h3>
            <p>
              Select all passages required together. Add another set for an
              independent proof.
            </p>
            {current.proofs.map((set, i) => (
              <div key={i} className={styles.set}>
                {i ? `Or set ${i + 1}` : "Set 1"}
                {item.passages.map((p, j) => (
                  <label key={p.passageId}>
                    <input
                      type="checkbox"
                      aria-label={`Set ${i + 1}, passage ${j + 1}`}
                      checked={set.includes(p.passageId)}
                      onChange={(e) =>
                        edit({
                          proofs: current.proofs.map((entries, k) =>
                            k !== i
                              ? entries
                              : e.target.checked
                                ? [...entries, p.passageId]
                                : entries.filter((id) => id !== p.passageId),
                          ),
                        })
                      }
                    />
                    {j + 1}
                  </label>
                ))}
                <button
                  onClick={() =>
                    edit({ proofs: current.proofs.filter((_, k) => i !== k) })
                  }
                >
                  Remove set
                </button>
              </div>
            ))}
            <button
              disabled={current.proofs.length >= 10}
              onClick={() => edit({ proofs: [...current.proofs, []] })}
            >
              + Add proof set
            </button>
            <label>
              Reason for correction or dispute
              <textarea
                rows={2}
                value={current.note}
                maxLength={1500}
                onChange={(e) => edit({ note: e.target.value })}
              />
            </label>
            <label>
              Reviewer
              <input
                value={reviewer}
                maxLength={100}
                onChange={(e) => setReviewer(e.target.value)}
                placeholder="Your name"
              />
            </label>
            <div className={styles.actions}>
              <button
                className={styles.primary}
                onClick={() => act("reviewed")}
              >
                Mark reviewed
              </button>
              <button onClick={() => act("disputed")}>Dispute</button>
              {current.status !== "pending" && (
                <button onClick={() => edit({})}>Reopen</button>
              )}
            </div>
          </section>
        </div>
      </fieldset>
    </main>
  );
}
