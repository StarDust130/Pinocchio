import { BrainCircuit, Microscope, Zap } from "lucide-react";
import { outcomeCounts } from "@/benchmark/insights";
import { milliseconds, percent } from "@/benchmark/presentation";
import type { BenchmarkReport } from "@/benchmark/runner";

type Run = BenchmarkReport["runs"][number];
const names: Record<string, string> = {
  quick: "Quick",
  semantic: "Semantic",
  deep: "Deep",
};

function LatencyPlot({ runs }: { runs: Run[] }) {
  const points = runs.flatMap(({ engine, metrics: { p50Ms, accuracy } }) =>
    p50Ms !== null && p50Ms > 0 && accuracy !== null
      ? [{ engine, time: p50Ms, accuracy }]
      : [],
  );
  if (!points.length)
    return <p className="lab-note">No positive median times recorded.</p>;
  const logs = points.map(({ time }) => Math.log10(time));
  const min = Math.floor(Math.min(...logs));
  const max = Math.max(min + 1, Math.ceil(Math.max(...logs)));
  const x = (log: number) => (100 * (log - min)) / (max - min);
  return (
    <>
      <div
        className="lab-plot"
        role="img"
        aria-label={points
          .map(
            ({ engine, time, accuracy }) =>
              names[engine] +
              " " +
              percent(accuracy) +
              " at " +
              milliseconds(time),
          )
          .join(", ")}
      >
        {[0, 50, 100].map((y) => (
          <span key={y} style={{ bottom: y + "%" }}>
            {y}%
          </span>
        ))}
        {Array.from({ length: max - min + 1 }, (_, i) => min + i).map(
          (tick) => (
            <small key={tick} style={{ left: x(tick) + "%" }}>
              {Number((10 ** tick).toPrecision(2))}
            </small>
          ),
        )}
        {points.map(({ engine, time, accuracy }) => (
          <i
            key={engine}
            data-engine={engine}
            title={
              names[engine] +
              " · " +
              percent(accuracy) +
              " · " +
              milliseconds(time)
            }
            style={{
              left: x(Math.log10(time)) + "%",
              bottom: accuracy * 100 + "%",
            }}
          />
        ))}
      </div>
      <div className="lab-legend">
        {points.map(({ engine }) => (
          <span data-engine={engine} key={engine}>
            {names[engine]}
          </span>
        ))}
      </div>
    </>
  );
}

export function Overview({ runs }: { runs: Run[] }) {
  const measured = runs.filter(
    ({ metrics: m }) => m.unrun + m.errors < m.total,
  );
  return (
    <>
      <div className="lab-comparison">
        {runs.map(({ engine, metrics: m }) => {
          const Icon =
            engine === "quick"
              ? Zap
              : engine === "semantic"
                ? BrainCircuit
                : Microscope;
          const hits = m.confusion.contradicted.contradicted;
          return (
            <section key={engine} className="lab-engine" data-engine={engine}>
              <h3>
                <Icon size={19} />
                {names[engine]}
              </h3>
              <div className="lab-score">
                <strong>
                  {m.unrun + m.errors === m.total ? "N/A" : percent(m.accuracy)}
                </strong>
                <span>verdict accuracy</span>
                <small>
                  {m.correct} / {m.total} correct
                </small>
              </div>
              <div className="lab-bar" aria-hidden="true">
                <i style={{ width: percent(m.accuracy ?? 0) }} />
              </div>
              <dl>
                <div>
                  <dt>False approvals</dt>
                  <dd>
                    {m.unrun + m.errors === m.total ? "N/A" : m.falseApprovals}
                  </dd>
                </div>
                <div>
                  <dt>Median time</dt>
                  <dd>{milliseconds(m.p50Ms)}</dd>
                </div>
              </dl>
              <details>
                <summary>Evidence &amp; contradictions</summary>
                <p>
                  Correct evidence ·{" "}
                  {m.evidenceTotal
                    ? Math.round(
                        (m.evidenceCorrectness ?? 0) * m.evidenceTotal,
                      ) +
                      " / " +
                      m.evidenceTotal
                    : "N/A"}
                </p>
                <p>
                  Contradictions caught ·{" "}
                  {hits + m.missedContradictions
                    ? hits + " / " + (hits + m.missedContradictions)
                    : "N/A"}
                </p>
              </details>
            </section>
          );
        })}
      </div>
      {!runs.some((r) => r.engine === "deep") && (
        <p className="lab-unmeasured">
          <Microscope size={15} /> Deep was not measured in this report.
        </p>
      )}
      {measured.length > 0 && (
        <div className="lab-charts">
          <figure>
            <figcaption>Verdict outcomes</figcaption>
            <p className="lab-note">Correct includes justified uncertainty.</p>
            {measured.map(({ engine, metrics }) => {
              const counts = Object.entries(outcomeCounts(metrics));
              return (
                <div className="lab-distribution" key={engine}>
                  <b>{names[engine]}</b>
                  <div
                    role="img"
                    aria-label={counts
                      .map(([label, n]) => label + " " + n)
                      .join(", ")}
                  >
                    {counts.map(([label, n]) => (
                      <i
                        key={label}
                        data-outcome={label}
                        style={{ width: (100 * n) / metrics.total + "%" }}
                        title={label + " · " + n + " / " + metrics.total}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="lab-legend">
              {Object.keys(outcomeCounts(runs[0].metrics)).map((label) => (
                <span data-outcome={label} key={label}>
                  {label}
                </span>
              ))}
            </div>
          </figure>
          <figure>
            <figcaption>Accuracy vs. latency</figcaption>
            <p className="lab-note">
              Median evaluation time in ms · logarithmic scale
            </p>
            <LatencyPlot runs={measured} />
          </figure>
        </div>
      )}
    </>
  );
}
