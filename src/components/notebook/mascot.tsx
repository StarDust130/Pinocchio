import type { EvaluationResult } from "@/engine";
import type { CSSProperties } from "react";

const restingNose = 0.34;

export function noseScale(result?: EvaluationResult) {
  if (!result?.claims.length) return restingNose;
  const share = result.counts.contradicted / result.claims.length;
  return restingNose + (1 - restingNose) * share;
}

export function mascotState(
  busy: boolean,
  error: boolean,
  empty: boolean,
  report?: EvaluationResult,
) {
  if (busy) return "thinking";
  if (error) return "error";
  if (report) {
    if (report.counts.contradicted) return "contradiction";
    if (report.counts.unsupported) return "missing-proof";
    if (report.counts.uncertain) return "uncertain";
    if (report.counts.supported) return "verified";
    return "empty";
  }
  return empty ? "empty" : "welcome";
}

export function Mascot({
  state,
  scale,
}: {
  state: ReturnType<typeof mascotState>;
  scale: number;
}) {
  if (state === "contradiction") {
    const style: CSSProperties & { "--nose-scale": number } = {
      "--nose-scale": scale,
    };
    return (
      <svg
        className="mascot mascot-contradiction"
        viewBox="62 17 139 181"
        aria-hidden="true"
        data-nose-scale={scale}
      >
        <image
          href="/mascot/static/contradiction-base.svg"
          x="62"
          y="17"
          width="139"
          height="181"
        />
        <g transform="translate(118 76)">
          <path
            className="mascot-nose"
            style={style}
            d="M0-4q37-2 72 1 13 5 2 12l-74-4"
            fill="#d79257"
            stroke="#38291f"
            strokeWidth="2.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    );
  }
  return (
    <picture className="mascot">
      <source
        media="(prefers-reduced-motion: reduce)"
        srcSet={`/mascot/static/${state}.svg`}
      />
      <img
        key={state}
        src={`/mascot/${state}.svg`}
        width={180}
        height={208}
        alt=""
      />
    </picture>
  );
}
