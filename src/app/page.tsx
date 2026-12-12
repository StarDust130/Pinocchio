import { Workspace } from "@/components/notebook/workspace";
import { cases } from "@/benchmark/data";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ benchmark?: string }>;
}) {
  const { benchmark } = await searchParams;
  const scenario = cases.find(({ id }) => id === benchmark);
  return (
    <Workspace
      key={scenario?.id}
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
