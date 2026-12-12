import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { deepExamples, type Challenge } from "@/deep/examples";
import type { EvaluationResult } from "@/engine";
import examples from "../../../datasets/examples.json";
import semanticExamples from "../../../datasets/semantic-examples.json";

const titles: Record<string, string> = {
  supported: "Fully supported",
  unsupported: "Missing evidence",
  mixed: "Mixed verdicts",
};
const groups = [...new Set(semanticExamples.map(({ group }) => group))];
const difficulties: Record<string, string> = {
  Easy: "🟢",
  Medium: "🟡",
  Hard: "🟠",
  Expert: "🔴",
  Adversarial: "🛡️",
};

function TextExamples({
  mode,
  selected,
  onSelect,
}: {
  mode: EvaluationResult["mode"];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <Tabs.Root
      key={mode}
      defaultValue={mode === "semantic" ? groups[0] : "basic"}
    >
      <Tabs.List className="example-tabs" aria-label="Text example category">
        <Tabs.Tab value="basic">Basic</Tabs.Tab>
        {groups.map((group) => (
          <Tabs.Tab key={group} value={group}>
            {group.split(" · ")[0]}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      <Tabs.Panel value="basic">
        {examples.map(({ id }) => (
          <Popover.Close
            key={id}
            aria-pressed={selected === id}
            onClick={() => onSelect(id)}
          >
            <strong>{titles[id]}</strong>
            {selected === id && <Check size={15} aria-hidden="true" />}
          </Popover.Close>
        ))}
      </Tabs.Panel>
      {groups.map((group) => (
        <Tabs.Panel key={group} value={group}>
          {semanticExamples
            .filter((item) => item.group === group)
            .map(({ id, title, description }) => (
              <Popover.Close
                key={id}
                aria-pressed={selected === id}
                onClick={() => onSelect(id)}
              >
                <strong>{title}</strong>
                <span>{description}</span>
                {selected === id && <Check size={15} aria-hidden="true" />}
              </Popover.Close>
            ))}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}

export function ExampleLibrary({
  mode,
  busy,
  example,
  challenge,
  onExample,
  onChallenge,
}: {
  mode: EvaluationResult["mode"];
  busy: boolean;
  example: string;
  challenge?: Challenge;
  onExample: (id: string) => void;
  onChallenge: (challenge: Challenge) => void;
}) {
  const [open, setOpen] = useState(false);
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
                      <p className="library-metadata">
                        {product.description} · {product.pages} pages
                        {challenges && ` · ${challenges.length} challenges`}
                      </p>
                      {challenges ? (
                        <div className="challenge-list">
                          {challenges.map((item) => (
                            <Popover.Close
                              key={item.id}
                              aria-pressed={challenge?.id === item.id}
                              onClick={() => onChallenge(item)}
                            >
                              <strong>{item.title}</strong>
                              <small>
                                {difficulties[item.difficulty]}{" "}
                                {item.difficulty}
                                {item.documentIds.length > 1
                                  ? " · Two PDFs"
                                  : ""}
                              </small>
                              {challenge?.id === item.id && (
                                <Check size={15} aria-hidden="true" />
                              )}
                            </Popover.Close>
                          ))}
                        </div>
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
