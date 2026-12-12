import type { Category } from "./benchmark-cases.ts";
import type { Suite } from "../src/benchmark/data.ts";
import type { Verdict } from "../src/engine/types.ts";

type Reference = [
  family: string,
  title: string,
  domain: string,
  suite: Suite,
  categories: Category[],
  documents: string[][],
];

const support = "Customer support",
  school = "Education",
  inspection = "Inspection",
  technical = "Technical documentation",
  civic = "Public services";

// The intervening register entries are part of the original reference, never labels.
const register = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    name === "kiln"
      ? `Firing log K${100 + i} • Studio ${1 + (i % 7)} recorded ${4 + (i % 21)} stoneware pieces. Shelf ${1 + (i % 8)} was cleared after cooling. Glaze batch G${20 + (i % 5)} was returned to storage.`
      : `Transit record ${800 + i} • The ${["Birch", "Rowan", "Cedar"][i % 3]} service carried ${10 + (i % 32)} passengers on trip ${i + 1}. At the terminus, the driver deposited ${i % 9} lost items with the station clerk.`,
  ).join("\n");

export const references: Reference[] = [
  [
    "orchard",
    "Fruit box swaps",
    support,
    "development",
    ["paraphrase", "scope"],
    [
      [
        "Subscribers may swap a fruit box for vegetables until noon on Tuesday.",
        "There is no swap fee.",
      ],
      ["The weekly produce exchange is free of charge."],
    ],
  ],
  [
    "recital",
    "Recital auditions",
    school,
    "development",
    ["exact", "context"],
    [
      [
        "Every winter recital applicant must upload one recording.",
        "The recording must be under four minutes.",
      ],
    ],
  ],
  [
    "printhead",
    "Printhead calibration",
    technical,
    "development",
    ["quantity", "scope"],
    [
      [
        "Calibration starts only after the nozzle reaches 180 °C.",
        "The display flashes twice when calibration finishes.",
      ],
    ],
  ],
  [
    "banner",
    "Street banner permits",
    civic,
    "development",
    ["context", "quantity"],
    [
      ["The permit fee for each street banner is 40 crowns."],
      [
        "Registered charities pay half the standard banner fee.",
        "Moss Choir is a registered charity.",
      ],
    ],
  ],
  [
    "linen",
    "Linen intake",
    inspection,
    "development",
    ["entity", "scope"],
    [
      [
        "Inspectors place torn sheets in a red bin.",
        "Clean, intact sheets go on the oak shelf.",
      ],
    ],
  ],
  [
    "tuner",
    "Piano tuning appointments",
    support,
    "development",
    ["paraphrase", "scope"],
    [
      [
        "The tuner visits on Thursdays only.",
        "Appointments in the harbor district begin after 2 pm.",
      ],
    ],
  ],
  [
    "observatory",
    "Solar lab registration",
    school,
    "validation",
    ["context", "scope"],
    [
      ["Students register for a lab after completing the orientation."],
      [
        "The solar lab requires a signed tutor note in addition to normal registration.",
      ],
    ],
  ],
  [
    "palette",
    "Palette imports",
    technical,
    "validation",
    ["quantity", "paraphrase"],
    [
      [
        "The editor accepts palettes of up to 64 colors.",
        "Importing a palette preserves its swatch names.",
      ],
    ],
  ],
  [
    "textile",
    "Textile tags",
    inspection,
    "validation",
    ["contradiction", "quantity"],
    [
      [
        "A fabric roll must carry two tags.",
        "Put one tag at each end.",
        "Tags must be legible.",
      ],
    ],
  ],
  [
    "desk",
    "Town desk hours",
    civic,
    "validation",
    ["ambiguity", "missing"],
    [
      [
        "The north desk closes at five.",
        "The south desk closes at six.",
        "The notice says to return the form to the desk.",
      ],
    ],
  ],
  [
    "rental",
    "Costume deposits",
    support,
    "validation",
    ["context", "contradiction", "adversarial"],
    [
      ["From 1 March 2026, the costume deposit is 12 tokens."],
      [
        "This amendment replaces the March rule on 1 July 2026. The costume deposit then rises to 18 tokens.",
      ],
    ],
  ],
  [
    "flute",
    "Flute lending",
    school,
    "validation",
    ["compound", "scope"],
    [
      [
        "Beginners may borrow flutes and stands.",
        "The school never lends reeds to beginners.",
      ],
    ],
  ],
  [
    "seed",
    "Seed exchange",
    civic,
    "held-out",
    ["scope", "contradiction", "adversarial"],
    [
      [
        "Residents may take five seed packets per week.",
        "The limit for rare varieties is one packet per week.",
      ],
    ],
  ],
  [
    "caption",
    "Caption export",
    technical,
    "held-out",
    ["entity", "context"],
    [
      [
        "Subtitles use UTF-8.",
        "Transcript files use UTF-16.",
        "Only transcripts include speaker names.",
      ],
    ],
  ],
  [
    "badge",
    "Volunteer credentials",
    civic,
    "held-out",
    ["contradiction", "scope"],
    [
      [
        "Volunteers collect badges after signing the attendance register.",
        "Badges are returned at checkout.",
      ],
    ],
  ],
  [
    "aquarium",
    "Tank readings",
    inspection,
    "held-out",
    ["quantity", "compound"],
    [
      [
        "Log the water level every 90 minutes.",
        "Record water temperature every three hours.",
      ],
    ],
  ],
  [
    "folio",
    "Portfolio assessment",
    school,
    "held-out",
    ["scope", "context"],
    [
      [
        "All portfolios need two sketches.",
        "Digital portfolios also need a process video.",
      ],
      ["Mei submitted a digital portfolio."],
    ],
  ],
  [
    "choir",
    "Choir rehearsal",
    school,
    "held-out",
    ["ambiguity", "entity"],
    [
      [
        "The alto group uses Room 9.",
        "The tenor group uses Room 7.",
        "Robin sings in one of these groups.",
      ],
    ],
  ],
  [
    "fountain",
    "Fountain repairs",
    civic,
    "held-out",
    ["scope", "missing"],
    [
      [
        "On weekdays, fountain faults go to the parks desk.",
        "On weekends, report faults to the duty gardener.",
      ],
    ],
  ],
  [
    "codec",
    "Audio encoding",
    technical,
    "held-out",
    ["adversarial", "scope", "contradiction"],
    [
      [
        "Lossless mode never removes silent frames.",
        "Preview mode drops silent frames by default.",
      ],
    ],
  ],
  [
    "rowboat",
    "Rowboat bookings",
    support,
    "held-out",
    ["quantity", "context"],
    [
      [
        "A rowboat costs 6 shells per hour.",
        "Rentals are billed in complete hours, rounded up.",
      ],
    ],
  ],
  [
    "mural",
    "Mural sign-off",
    inspection,
    "held-out",
    ["context", "scope", "adversarial"],
    [
      [
        "A mural may be signed off only when the varnish is dry.",
        "Dry varnish alone is insufficient.",
      ],
      ["The artist must supply a dated photograph before sign-off."],
    ],
  ],
  [
    "pin",
    "Map pin history",
    technical,
    "held-out",
    ["scope", "quantity"],
    [
      [
        "Map version 3 keeps deleted pins for 14 days.",
        "Starting with version 4, deleted pins remain recoverable for 72 hours.",
      ],
    ],
  ],
  [
    "fable",
    "Story translation",
    school,
    "held-out",
    ["compound", "missing"],
    [
      [
        "For the translation task, submit a glossary and a reflection.",
        "The reflection must be in Spanish.",
      ],
    ],
  ],
  [
    "lighthouse",
    "Visitor tickets",
    support,
    "held-out",
    ["adversarial", "scope", "context"],
    [
      ["Tickets are valid at any lighthouse on the coast."],
      [
        "Exception effective 1 January 2026: East Light accepts guided tour bookings only. Ordinary tickets are invalid there.",
      ],
    ],
  ],
  [
    "linenpress",
    "Poster press register",
    inspection,
    "held-out",
    ["quantity", "ambiguity"],
    [
      [
        "Press A printed 2,000 posters.",
        "Press B printed 1,500 posters.",
        "One of the presses was inspected late.",
      ],
    ],
  ],
  [
    "midi",
    "MIDI clock",
    technical,
    "held-out",
    ["adversarial", "exact"],
    [
      [
        "The sequencer sends 24 clock pulses per quarter note.",
        "The manual repeats that a quarter note contains exactly 24 clock pulses.",
      ],
    ],
  ],
  [
    "cafe",
    "Café rewards",
    support,
    "held-out",
    ["scope", "compound"],
    [
      [
        "🍵 Every hot drink earns a stamp except espresso.",
        "A cold brew never earns a stamp.",
      ],
    ],
  ],
  [
    "kiln",
    "Ceramics ledger",
    school,
    "held-out",
    ["context", "scope", "adversarial"],
    [
      [
        "Studio students may book a firing every Friday.",
        register("kiln", 260),
        "Friday exception: visiting students must book on Mondays instead. They cannot book on Fridays.",
      ],
    ],
  ],
  [
    "transit",
    "Shuttle service log",
    civic,
    "held-out",
    ["context", "scope", "contradiction"],
    [
      [
        "The shuttle ordinarily stops at all stations after dusk.",
        register("transit", 415),
        "Night service update: from 15 May 2026 the shuttle skips Lantern station after dusk.",
      ],
    ],
  ],
];

export const generation = {
  model: "GPT-6 (Codex session)",
  revision: "Exact build unavailable",
  settings: "Inherited session settings. Sampling parameters unavailable.",
  prompt:
    "Write a natural two-sentence answer summarizing the key constraints of each record from its sources. Compute the fee for Moss Choir. Keep answers concise and factual.",
  method:
    "One in-session response to eight source records, before labeling. Same model as the fixture author.",
};

const generated = {
  orchard:
    "Subscribers have until noon on Tuesday to trade their fruit box for vegetables. The swap is free.",
  recital:
    "Winter recital applicants must upload one recording. It needs to be shorter than four minutes.",
  printhead:
    "The nozzle must reach 180 °C before calibration can begin. Two flashes on the display signal that calibration is complete.",
  banner:
    "Registered charities get a 50% discount on street banner permits. Moss Choir pays 20 crowns per banner.",
  linen:
    "Inspectors put torn sheets in the red bin. Clean sheets without tears belong on the oak shelf.",
  tuner:
    "The piano tuner only visits on Thursdays. Harbor district appointments start after 2 pm.",
  observatory:
    "Students must finish orientation before registering for a lab. The solar lab also requires a signed note from a tutor.",
  palette:
    "You can import palettes with up to 64 colors. The editor keeps the original swatch names.",
};
const secondBatch = {
  caption:
    "Subtitles use UTF-8, while transcripts use UTF-16. Only transcripts include speaker names.",
  aquarium:
    "Log the water level every hour and a half. Record the water temperature every three hours.",
  folio:
    "Every portfolio needs two sketches. Mei’s digital submission also requires a process video.",
  fountain:
    "Report fountain problems to the parks desk on weekdays. On weekends, contact the duty gardener instead.",
  rowboat:
    "Renting a rowboat costs six shells per hour. Any part of an hour counts as a full hour.",
  pin: "Version 3 keeps deleted map pins for two weeks. From version 4 onward, you have 72 hours to recover them.",
};
export const heldOutGeneration = {
  ...generation,
  prompt:
    "Write a concise summary of each of these six records from its sources. Use two sentences per record and preserve exceptions.",
  method:
    "One in-session response to six source records, before labeling. Same model as the fixture author.",
};

// Each inner list is a complete proof. Coordinates index the original passages in document order.
type Label = [
  verdict: Verdict,
  sets: number[][],
  rationale: string,
  standalone?: string,
];
type Fixture = [answer: string, labels: Label[], spans?: string[]];
const yes = (sets: number[][], why: string, standalone?: string): Label => [
  "supported",
  sets,
  why,
  standalone,
];
const no = (sets: number[][], why: string, standalone?: string): Label => [
  "contradicted",
  sets,
  why,
  standalone,
];
const absent = (why: string): Label => ["unsupported", [], why];
const unclear = (items: number[], why: string): Label => [
  "uncertain",
  [items],
  why,
];

const cases: Record<string, Fixture> = {
  orchard: [
    generated.orchard,
    [
      yes([[0]], "The cutoff and exchange are explicit."),
      yes(
        [[1], [2]],
        "Either document independently waives the fee.",
        "The fruit box swap is free.",
      ),
    ],
  ],
  recital: [
    generated.recital,
    [
      yes([[0]], "One recording is required."),
      yes(
        [[1]],
        "The upper limit is exclusive.",
        "The winter recital recording must be shorter than four minutes.",
      ),
    ],
  ],
  printhead: [
    generated.printhead,
    [
      yes([[0]], "Temperature is a prerequisite."),
      yes([[1]], "Two flashes signal completion."),
    ],
  ],
  banner: [
    generated.banner,
    [
      yes([[1]], "Half price is a 50% reduction."),
      yes(
        [[0, 1, 2]],
        "Apply the charity rate to 40 crowns using the choir’s status.",
      ),
    ],
  ],
  linen: [
    generated.linen,
    [
      yes([[0]], "The red bin takes torn sheets."),
      yes([[1]], "The shelf takes intact, clean linen."),
    ],
  ],
  tuner: [
    generated.tuner,
    [
      yes([[0]], "The weekly restriction is explicit."),
      yes([[1]], "The afternoon rule is district specific."),
    ],
  ],
  observatory: [
    generated.observatory,
    [
      yes([[0]], "Orientation precedes registration."),
      yes([[1]], "Solar lab adds a signature requirement."),
    ],
  ],
  palette: [
    generated.palette,
    [yes([[0]], "The limit includes 64."), yes([[1]], "Import retains names.")],
  ],
  textile: [
    "One tag is enough for a roll. Both tags must be legible.",
    [
      no([[0], [1]], "Two tags are required, one per end."),
      yes(
        [
          [0, 2],
          [1, 2],
        ],
        "The legibility rule applies to both required tags.",
      ),
    ],
  ],
  desk: [
    "The designated return desk closes at five. You can mail the form.",
    [
      unclear([0, 1, 2], "The return desk could be either of the two."),
      absent("The notice says nothing about postal returns."),
    ],
  ],
  rental: [
    "In August 2026 the deposit is still 12 tokens. The new rate starts in September.",
    [
      no([[1]], "The amendment already applies in August."),
      no(
        [[1]],
        "July is the effective month.",
        "The new costume deposit rate starts in September 2026.",
      ),
    ],
  ],
  flute: [
    "Beginners can borrow flutes, stands and reeds.",
    [
      yes([[0]], "Flutes are included."),
      yes([[0]], "Stands are included.", "Beginners can borrow stands."),
      no(
        [[1]],
        "The exclusion names beginners.",
        "Beginners can borrow reeds.",
      ),
    ],
    ["Beginners can borrow flutes", "stands", "reeds."],
  ],
  seed: [
    "Any resident can take five rare packets per week. Residents may take five ordinary packets a week.",
    [
      no([[1]], "Rare varieties have a stricter limit."),
      yes([[0]], "The standard weekly allowance covers ordinary seeds."),
    ],
  ],
  caption: [
    secondBatch.caption,
    [
      yes([[0]], "The encoding matches."),
      yes([[1]], "Transcript encoding differs from subtitle encoding."),
      yes([[2]], "Speaker names are exclusive to transcripts."),
    ],
    [
      "Subtitles use UTF-8",
      "transcripts use UTF-16.",
      "Only transcripts include speaker names.",
    ],
  ],
  badge: [
    "Volunteers collect badges before signing in. Volunteers return badges at checkout.",
    [
      no([[0]], "The order is reversed."),
      yes([[1]], "Checkout is the return point."),
    ],
  ],
  aquarium: [
    secondBatch.aquarium,
    [
      yes([[0]], "An hour and a half equals 90 minutes."),
      yes([[1]], "The temperature interval is three hours."),
    ],
  ],
  folio: [
    secondBatch.folio,
    [
      yes([[0]], "Two sketches apply to all portfolios."),
      yes([[1, 2]], "Mei’s submission is digital so the extra rule applies."),
    ],
  ],
  choir: [
    "Robin rehearses in Room 9. The tenors use Room 7.",
    [
      unclear([0, 1, 2], "Robin’s group is ambiguous."),
      yes([[1]], "The tenor room is named."),
    ],
  ],
  fountain: [
    secondBatch.fountain,
    [
      yes([[0]], "Weekday routing is explicit."),
      yes(
        [[1]],
        "Weekend routing changes.",
        "Report fountain problems to the duty gardener on weekends.",
      ),
    ],
  ],
  codec: [
    "Even lossless mode drops silent frames by default. Preview mode keeps every silent frame by default.",
    [
      no([[0]], "The lossless rule is unconditional."),
      no([[1]], "The default is removal."),
    ],
  ],
  rowboat: [
    secondBatch.rowboat,
    [
      yes([[0]], "The unit rate matches."),
      yes(
        [[1]],
        "Upward rounding charges a complete hour.",
        "Partial hours of rowboat rental are billed as full hours.",
      ),
    ],
  ],
  mural: [
    "Once the varnish dries, the mural can be signed off without a photo. A dated photo is optional.",
    [
      no([[2]], "The photo is a prerequisite regardless of dryness."),
      no(
        [[2]],
        "The photo is mandatory.",
        "A dated photo is optional for mural sign-off.",
      ),
    ],
  ],
  pin: [
    secondBatch.pin,
    [
      yes([[0]], "Fourteen days is two weeks."),
      yes(
        [[1]],
        "The newer rule is inclusive of version 4.",
        "Deleted pins can be recovered for 72 hours from version 4 onward.",
      ),
    ],
  ],
  fable: [
    "Submit a glossary and a reflection. The glossary must be bilingual.",
    [
      yes([[0]], "A glossary is required."),
      yes([[0]], "A reflection is required.", "Submit a reflection."),
      absent("No language rule is specified for the glossary."),
    ],
    ["Submit a glossary", "a reflection.", "The glossary must be bilingual."],
  ],
  lighthouse: [
    "Ordinary tickets still work at East Light in June 2026. East Light requires a guided booking in June 2026.",
    [
      no([[1]], "The dated exception overrides general validity."),
      yes([[1]], "The booking requirement is already in effect."),
    ],
  ],
  linenpress: [
    "Press A was inspected late. Press B printed 2,000 posters.",
    [
      unclear(
        [0, 1, 2],
        "The late inspection is not tied to a specific press.",
      ),
      no([[1]], "Press B produced 1,500."),
    ],
  ],
  midi: [
    "The sequencer sends 24 pulses per quarter note. A quarter note gets exactly 48 clock pulses.",
    [
      yes([[0], [1]], "Both statements specify 24."),
      no([[0], [1]], "Either statement rules out 48."),
    ],
  ],
  cafe: [
    "🍵 Espresso earns a stamp, but cold brew does not.",
    [
      no([[0]], "Espresso is explicitly excluded."),
      yes(
        [[1]],
        "Cold brew is excluded too.",
        "Cold brew does not earn a stamp.",
      ),
    ],
    ["Espresso earns a stamp", "cold brew does not."],
  ],
  kiln: [
    "Visiting students may book a firing every Friday. Visitors must book on Monday.",
    [
      no([[2]], "The visitor exception explicitly bars Fridays."),
      yes(
        [[2]],
        "Visiting students must book on Monday.",
        "Visiting students must book a firing on Monday.",
      ),
    ],
  ],
  transit: [
    "In June 2026 the shuttle stops at Lantern after dusk. Before the update, night service ordinarily stopped at every station.",
    [
      no([[2]], "June is after the Lantern exception began."),
      yes([[0, 2]], "The original rule applies before the update."),
    ],
  ],
};

export function fixture(family: string) {
  const output = cases[family];
  const provenance = Object.hasOwn(generated, family)
    ? generation
    : Object.hasOwn(secondBatch, family)
      ? heldOutGeneration
      : undefined;
  return { output, provenance };
}
