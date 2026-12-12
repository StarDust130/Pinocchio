import "./playground.css";
import { Workspace } from "@/components/notebook/workspace";
import semanticExamples from "../../datasets/semantic-examples.json";
import { cases } from "@/benchmark/data";

import { summarizeExample } from "@/components/notebook/example-outcomes";
import type { Verdict } from "@/engine";
import semanticLabels from "../../datasets/semantic-example-labels.json";
import deepLabels from "../../datasets/deep/challenge-labels.json";

const expectedOutcomes = {
  semantic: Object.fromEntries(
    Object.entries(semanticLabels).map(([id, labels]) => [
      id,
      summarizeExample(Object.values(labels) as Verdict[]),
    ]),
  ),
  deep: Object.fromEntries(
    deepLabels.map(({ id, claims }) => [
      id,
      summarizeExample(claims.map(({ verdict }) => verdict as Verdict)),
    ]),
  ),
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ benchmark?: string; example?: string }>;
}) {
  const { benchmark, example } = await searchParams;
  const selectedExample = semanticExamples.find(({ id }) => id === example);
  const scenario = cases.find(({ id }) => id === benchmark);
  return (
    <Workspace
      key={scenario?.id ?? selectedExample?.id}
      initialExample={selectedExample}
      expectedOutcomes={expectedOutcomes}
      scenario={
        scenario && {
          answer: scenario.answer,
          documents: scenario.sources.map(
            ({ sourceId, page, text }, index) => ({
              id: sourceId,
              name: `${scenario.title} · Source ${index + 1}`,
              kind: "text",
              pages: [{ number: page, text }],
            }),
          ),
        }
      }
    />
  );
}
