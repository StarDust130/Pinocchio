"use client";
import { useState } from "react";
import { evaluate, type EvaluationResult } from "@/engine";
import examples from "../../datasets/examples.json";
export default function Home() {
  const [reference, setReference] = useState(examples[2].reference);
  const [answer, setAnswer] = useState(examples[2].answer);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState("");
  function run() { setError(""); setResult(null); try { setResult(evaluate({ reference, answer })); } catch (e) { setError(e instanceof Error ? e.message : "Evaluation failed"); } }
  return <main className="mx-auto max-w-5xl px-6 py-12">
    <header className="mb-10 flex items-center justify-between border-b border-stone-300 pb-5"><span className="font-bold tracking-tight">pinocchio.</span><span className="text-xs text-stone-600">v0.1 · Starter</span></header>
    <p className="mb-3 text-xs font-medium uppercase tracking-widest text-[#ae3d2b]">Evidence over confidence</p>
    <h1 className="mb-3 text-4xl font-semibold tracking-tight sm:text-5xl">Every claim needs proof.</h1>
    <p className="mb-8 text-stone-600">Compare an AI answer with its source. This starter uses conservative rules; semantic and hosted modes are not implemented yet.</p>
    <div className="mb-5 flex flex-wrap gap-2" aria-label="Examples">{examples.map((example) => <button key={example.id} className="rounded-full border border-stone-300 px-4 py-2 text-sm capitalize" onClick={() => {setReference(example.reference);setAnswer(example.answer);setResult(null);setError("");}}>{example.id}</button>)}</div>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-2 text-sm font-medium">Reference document<textarea className="min-h-48 rounded-lg border border-stone-300 bg-white p-4 font-normal" value={reference} onChange={(e)=>{setReference(e.target.value);setResult(null);}} maxLength={50000}/></label>
      <label className="grid gap-2 text-sm font-medium">AI answer<textarea className="min-h-48 rounded-lg border border-stone-300 bg-white p-4 font-normal" value={answer} onChange={(e)=>{setAnswer(e.target.value);setResult(null);}} maxLength={5000}/></label>
    </div>
    <div className="my-5 flex items-center justify-between"><span className="text-sm text-stone-600">Quick · Local rules</span><button className="rounded-lg bg-stone-900 px-5 py-3 text-sm font-semibold text-white" onClick={run}>Evaluate answer</button></div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {result && <section aria-live="polite" className="grid gap-3 border-t border-stone-300 pt-6"><h2 className="text-xl font-semibold">Supported sentence rate: {result.groundedness===null?"N/A":`${Math.round(result.groundedness*100)}%`}</h2><p className="text-sm text-stone-600">{result.warnings.join(" ")}</p>{result.claims.map((claim,i)=><article key={i} className="rounded-lg border border-stone-300 bg-white p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide">{claim.verdict}</p><p className="font-medium">{claim.text}</p><p className="mt-2 text-sm text-stone-600">{claim.reason}</p>{claim.evidence.map((e)=><blockquote key={e.start} className="mt-2 border-l-2 border-stone-400 pl-3 text-sm">{e.quote}</blockquote>)}</article>)}</section>}
  </main>;
}
