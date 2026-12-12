import examplePages from "./example-pages.json";

export const deepExamples = [
  {
    id: "support",
    label: "💬 WAWM",
    description: "Customer support",
    file: "customer-support-handbook",
    pages: examplePages.support,
  },
  {
    id: "academy",
    label: "🎓 Academy",
    description: "Software training",
    file: "software-training-manual",
    pages: examplePages.academy,
  },
  {
    id: "inspection",
    label: "🦺 Assure",
    description: "Inspection",
    file: "facility-inspection-rulebook",
    pages: examplePages.inspection,
  },
] as const;
export type DeepExample = (typeof deepExamples)[number];
export type Challenge = {
  id: string;
  title: string;
  difficulty: string;
  description: string;
  documentIds: string[];
  answer: string;
};
