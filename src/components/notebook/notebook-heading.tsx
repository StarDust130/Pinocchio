import type { ReactNode } from "react";
import { BookOpen, PenLine } from "lucide-react";
import { Mascot } from "./mascot";
import "./notebook-heading.css";

export function NotebookHeading({
  guide = false,
  children,
  description,
}: {
  guide?: boolean;
  children?: ReactNode;
  description: ReactNode;
}) {
  const Icon = guide ? BookOpen : PenLine;
  return (
    <header className="notebook-hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="notebook-eyebrow">
          <Icon size={15} aria-hidden="true" />
          {guide ? "Field guide" : "Playground"}
        </p>
        <h1 id="hero-title">
          {guide ? "Reading the " : "Trust, but "}
          <em>
            {guide ? "evidence" : "verify"}
            <span>.</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 160 12"
              preserveAspectRatio="none"
            >
              <path pathLength="1" d="M2 9Q77 -1 158 5Q115 3 61 10" />
            </svg>
          </em>
        </h1>
        <p className="hero-description">{description}</p>
      </div>
      <div className="mascot-stage" aria-hidden="true">
        <svg
          className="notebook-drawing"
          viewBox="0 0 324 160"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path
            strokeDasharray="2 6"
            d="M5 100C65 163 122 73 82 84C46 95 108 135 148 68"
          />
          <path d="M113 148q52-5 154 0m-132 4q35-3 85-1" opacity=".6" />
          <g className="ink-spark" stroke="var(--match)" strokeWidth="2.2">
            <path d="m130 24 3 9 9 2-9 4-2 9-4-9-9-2 9-4zM277 54v12m-6-6h12" />
            <path
              stroke="var(--conflict)"
              d="M242 27l5-12m4 19 10-6M114 112l5 5 11-14"
            />
          </g>
          {guide ? (
            <>
              <g
                transform="translate(33 25) rotate(-10 30 20)"
                className="ink-float"
              >
                <path
                  fill="#f9e5ba"
                  stroke="#694932"
                  d="M0 5Q18 0 30 10Q44 1 61 5L60 43Q41 40 30 48Q18 40 1 43Z"
                />
                <path
                  stroke="#956542"
                  d="M30 10v37M7 14q10-2 17 2M7 21q10-2 17 2M7 28q8-2 13 1M37 15q8-4 17-2M37 22q8-4 17-2M37 29q8-4 13-3"
                />
                <path fill="#c36c50" stroke="#834532" d="M44 5v15l4-4 4 3V4Z" />
              </g>
              <g
                stroke="#533b2c"
                strokeWidth="2.4"
                transform="translate(232 102)"
              >
                {[
                  ["#699779", 0],
                  ["#df9569", 7],
                  ["#cdb070", -2],
                ].map(([color, x], i) => (
                  <g key={color} transform={`translate(${x} ${i * 15})`}>
                    <path
                      d="M60 0H8Q-4 0 1 12Q2 15 8 15H60Z"
                      fill={String(color)}
                    />
                    <path
                      d="M61 3H17Q11 7 17 12H61Q57 7 61 3Z"
                      fill="#fbe6bc"
                    />
                    <path d="M22 8h29" stroke="#b69368" strokeWidth="1" />
                  </g>
                ))}
              </g>
            </>
          ) : (
            <>
              <g
                className="ink-float"
                transform="translate(35 29) rotate(-9 30 22)"
                stroke="#78563d"
                strokeWidth="2"
              >
                <path fill="#fae7c1" d="M0 16 64 0 40 45 26 30 18 41 17 25Z" />
                <path fill="#dfae7b" d="M17 25 64 0 26 30 18 41Z" />
                <path d="m26 30-4-2 42-28" />
              </g>
              <path
                stroke="var(--match)"
                strokeWidth="2.4"
                d="M250 109q20 4 38-19m-14-1 15-1-2 16"
              />
              <path stroke="var(--conflict)" d="M301 44l9-12m-12 2 13 9" />
            </>
          )}
        </svg>
        {children ?? <Mascot state="thinking" scale={0.34} />}
      </div>
    </header>
  );
}
