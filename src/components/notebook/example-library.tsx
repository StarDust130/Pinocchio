import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import { useEffect, useState } from "react";
import { Check, FileType } from "lucide-react";
import { deepExamples, type Challenge } from "@/deep/examples";
import type { EvaluationResult } from "@/engine";
import examples from "../../../datasets/examples.json";
import semanticExamples from "../../../datasets/semantic-examples.json";

import { summarizeExample, type ExpectedOutcome } from "./example-outcomes";
import type { Verdict } from "@/engine";

const titles: Record<string, string> = {
  contradicted: "Contradictory facts",
  supported: "Fully supported",
  unsupported: "Missing evidence",
  mixed: "Mixed verdicts",
};
const quickStyles: Record<
  string,
  { icon: string; description: string; tone: string }
> = {
  supported: {
    icon: "✅",
    description: "The answer follows the 30-day return rule.",
    tone: "correct",
  },
  contradicted: {
    icon: "↔️",
    description: "The answer reverses the return policy.",
    tone: "wrong",
  },
  unsupported: {
    icon: "🔎",
    description: "The answer promises an unlisted benefit.",
    tone: "missing",
  },
  mixed: {
    icon: "🧩",
    description: "One claim matches and another conflicts.",
    tone: "mixed",
  },
};
const groups = [...new Set(semanticExamples.map(({ group }) => group))];
const filters = [
  "All",
  "Correct",
  "Mixed",
  "Wrong",
  "No proof",
  "Uncertain",
] as const;

function ExampleRow({
  title,
  selected,
  difficulty,
  expected,
  note,
  onSelect,
}: {
  title: string;
  selected: boolean;
  difficulty?: string;
  expected?: ExpectedOutcome;
  note?: string;
  onSelect: () => void;
}) {
  return (
    <Popover.Close
      className="library-row"
      aria-pressed={selected}
      onClick={onSelect}
    >
      <strong>{title}</strong>
      {selected && <Check size={15} aria-hidden="true" />}
      {(expected || difficulty || note) && (
        <span className="library-row-meta">
          {expected && (
            <small className="example-outcome" data-outcome={expected.outcome}>
              Expected · {expected.outcome}
            </small>
          )}
          {expected?.includesUncertainty &&
            expected.outcome !== "Uncertain" && (
              <small className="example-outcome" data-outcome="Uncertain">
                Includes uncertainty
              </small>
            )}
          {expected?.includesUnsupported && expected.outcome !== "No proof" && (
            <small className="example-outcome" data-outcome="No proof">
              Includes missing proof
            </small>
          )}
          {difficulty && (
            <small className="example-difficulty" data-difficulty={difficulty.toLowerCase()}>{difficulty}</small>
          )}
          {note && <small>{note}</small>}
        </span>
      )}
    </Popover.Close>
  );
}

function TextExamples({
  mode,
  selected,
  expected,
  onSelect,
}: {
  mode: EvaluationResult["mode"];
  selected: string;
  expected: Record<string, ExpectedOutcome>;
  onSelect: (id: string) => void;
}) {
  if (mode === "quick") {
    return (
      <div className="challenge-list quick-example-list">
        {examples.map(({ id }) => {
          const { icon, description, tone } = quickStyles[id];
          return (
            <Popover.Close
              key={id}
              className="quick-example-row"
              data-tone={tone}
              aria-pressed={selected === id}
              aria-label={titles[id]}
              aria-describedby={`quick-example-${id}`}
              onClick={() => onSelect(id)}
            >
              <span className="quick-example-icon" aria-hidden="true">
                {icon}
              </span>
              <span className="quick-example-copy">
                <strong>{titles[id]}</strong>
                <small id={`quick-example-${id}`}>{description}</small>
              </span>
              {selected === id && (
                <Check
                  className="quick-example-check"
                  size={15}
                  aria-hidden="true"
                />
              )}
            </Popover.Close>
          );
        })}
      </div>
    );
  }
  const simple = examples.map(({ id, expected }) => (
    <ExampleRow
      key={id}
      selected={selected === id}
      title={titles[id]}
      expected={
        mode === "deep" ? summarizeExample(expected as Verdict[]) : undefined
      }
      onSelect={() => onSelect(id)}
    />
  ));
  if (mode !== "semantic")
    return <div className="challenge-list">{simple}</div>;

  function rows(items: typeof semanticExamples) {
    return items.map(({ id, title, difficulty }) => (
      <ExampleRow
        key={id}
        selected={selected === id}
        title={title}
        difficulty={difficulty}
        expected={expected[id]}
        onSelect={() => onSelect(id)}
      />
    ));
  }
  return (
    <Tabs.Root className="library-layout" defaultValue="basic">
      <Tabs.List className="example-tabs" aria-label="Text example category">
        <Tabs.Tab value="basic">Basic</Tabs.Tab>
        {groups.map((group) => (
          <Tabs.Tab key={group} value={group}>
            {group.split(" · ")[0]}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      <Tabs.Panel value="basic" className="library-panel">
        <div className="challenge-list">
          {rows(
            semanticExamples.filter(({ id }) =>
              ["support", "benefits", "refunds"].includes(id),
            ),
          )}
        </div>
      </Tabs.Panel>
      {groups.map((group) => (
        <Tabs.Panel key={group} value={group} className="library-panel">
          <div className="challenge-list">
            {rows(semanticExamples.filter((item) => item.group === group))}
          </div>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}

export function ExampleLibrary({
  mode,
  expectedOutcomes,
  busy,
  example,
  challenge,
  onExample,
  onChallenge,
}: {
  mode: EvaluationResult["mode"];
  expectedOutcomes: {
    semantic: Record<string, ExpectedOutcome>;
    deep: Record<string, ExpectedOutcome>;
  };
  busy: boolean;
  example: string;
  challenge?: Challenge;
  onExample: (id: string) => void;
  onChallenge: (challenge: Challenge) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [kind, setKind] = useState("pdf");
  const [collection, setCollection] = useState<string>(deepExamples[0].id);
  const [catalog, setCatalog] = useState<Record<string, Challenge[]>>({});
  const [failed, setFailed] = useState<string>();
  const [retry, setRetry] = useState(0);
  const isDeep = mode === "deep";
  const activeKind = isDeep ? kind : "text";
  const product =
    deepExamples.find(({ id }) => id === collection) ?? deepExamples[0];
  const challenges = catalog[product.id];
  const visible = challenges?.filter(({ id }) => {
    const expected = expectedOutcomes.deep[id];
    return (
      filter === "All" ||
      expected?.outcome === filter ||
      (filter === "Uncertain" && expected?.includesUncertainty) ||
      (filter === "No proof" && expected?.includesUnsupported)
    );
  });

  useEffect(() => {
    if (!open || activeKind !== "pdf" || challenges) return;
    const controller = new AbortController();
    void import("@/deep/load-example")
      .then(({ loadChallenges }) => loadChallenges(product, controller.signal))
      .then((items) => {
        if (!controller.signal.aborted)
          setCatalog((previous) => ({ ...previous, [product.id]: items }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(product.id);
      });
    return () => controller.abort();
  }, [open, activeKind, challenges, product, retry]);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="example-library" disabled={busy}>
        📚 Example library
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={6}
          align="end"
          className="example-positioner"
        >
          <Popover.Popup
            className="example-list notebook-library"
            aria-label="Example library"
          >
            <Tabs.Root
              className="library-layout"
              value={activeKind}
              onValueChange={setKind}
            >
              {isDeep && (
                <Tabs.List className="example-tabs" aria-label="Example type">
                  <Tabs.Tab value="text">📝 Text examples</Tabs.Tab>
                  <Tabs.Tab value="pdf">📚 PDF challenges</Tabs.Tab>
                </Tabs.List>
              )}
              <Tabs.Panel value="text" className="library-panel">
                <TextExamples
                  mode={mode}
                  selected={example}
                  expected={expectedOutcomes.semantic}
                  onSelect={onExample}
                />
              </Tabs.Panel>
              {isDeep && (
                <Tabs.Panel value="pdf" className="library-panel">
                  <p className="example-caption">
                    Synthetic examples inspired by frty2 products
                  </p>
                  <Tabs.Root
                    className="library-layout"
                    value={collection}
                    onValueChange={setCollection}
                  >
                    <Tabs.List
                      className="example-tabs"
                      aria-label="PDF collection"
                    >
                      {deepExamples.map((item) => (
                        <Tabs.Tab key={item.id} value={item.id}>
                          {item.label}
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                    <Tabs.Panel value={collection} className="library-panel">
                      <div className="library-document">
                        <FileType size={17} aria-hidden="true" />
                        <span>
                          <strong>{product.file}.pdf</strong>
                          <small>
                            {product.pages} pages
                            {challenges && ` · ${challenges.length} challenges`}
                          </small>
                        </span>
                      </div>
                      {visible ? (
                        <>
                          <div
                            className="outcome-filters"
                            role="group"
                            aria-label="Filter by expected outcome"
                          >
                            {filters.map((item) => (
                              <button
                                key={item}
                                type="button"
                                aria-pressed={filter === item}
                                onClick={() => setFilter(item)}
                              >
                                {item}
                              </button>
                            ))}
                          </div>
                          <div className="challenge-list">
                            {visible.map((item) => (
                              <ExampleRow
                                key={item.id}
                                title={item.title}
                                selected={challenge?.id === item.id}
                                difficulty={item.difficulty}
                                expected={expectedOutcomes.deep[item.id]}
                                note={
                                  item.documentIds.length > 1
                                    ? "Two PDFs"
                                    : undefined
                                }
                                onSelect={() => onChallenge(item)}
                              />
                            ))}
                            {!visible.length && (
                              <p className="library-metadata" role="status">
                                No challenges match this outcome.
                              </p>
                            )}
                          </div>
                        </>
                      ) : failed === product.id ? (
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => {
                            setFailed(undefined);
                            setRetry(retry + 1);
                          }}
                        >
                          Retry loading challenges
                        </button>
                      ) : (
                        <p role="status" className="library-metadata">
                          Loading challenges…
                        </p>
                      )}
                    </Tabs.Panel>
                  </Tabs.Root>
                </Tabs.Panel>
              )}
            </Tabs.Root>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function selectedExampleTitle(example: string) {
  return (
    titles[example] ?? semanticExamples.find(({ id }) => id === example)?.title
  );
}
