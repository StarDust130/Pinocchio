export interface Quantity {
  value: bigint;
  unit: string;
}

export const amount = "((?:\\d{1,9}|\\d{1,3}(?:,\\d{3}){1,2})(?:\\.\\d{1,6})?)";
const currencyCode = "USD|EUR|GBP|CAD|AUD|JPY|INR";
const currencyPrefix = new RegExp(
  `^(${currencyCode}|[$€£¥₹])\\s*${amount}$`,
  "iu",
);
const currencySuffix = new RegExp(`^${amount}\\s+(${currencyCode})$`, "iu");
const measurement = new RegExp(
  `^${amount}(?:\\s*(%|kg|g|mg|km|m|cm|mm|lb|oz|ml|mL|L|lit(?:er|re)s?|kilomet(?:er|re)s?|met(?:er|re)s?|centimet(?:er|re)s?|millimet(?:er|re)s?|minutes?|hours?|days?|weeks?|months?|years?|seats?|items?|units?))?$`,
  "u",
);

const conversions = new Map<string, [unit: string, factor: bigint]>([
  ["kg", ["mg", 1_000_000n]],
  ["g", ["mg", 1_000n]],
  ["km", ["mm", 1_000_000n]],
  ["m", ["mm", 1_000n]],
  ["cm", ["mm", 10n]],
  ["L", ["ml", 1_000n]],
  ["liter", ["ml", 1_000n]],
  ["mL", ["ml", 1n]],
  ["hour", ["minute", 60n]],
  ["week", ["day", 7n]],
]);

export function quantity(amount: string, unit: string): Quantity {
  // Work in millionths of the base unit so decimals and conversions compare exactly.
  const [whole, fraction = ""] = amount.replaceAll(",", "").split(".");
  const value = BigInt(whole + fraction.padEnd(6, "0"));
  const namedUnits: Record<string, string> = {
    kilometer: "km",
    kilometre: "km",
    meter: "m",
    metre: "m",
    centimeter: "cm",
    centimetre: "cm",
    millimeter: "mm",
    millimetre: "mm",
    litre: "liter",
  };
  const singular =
    /^(?:liters|minutes|hours|days|weeks|months|years|seats|items|units)$/u.test(
      unit,
    )
      ? unit.slice(0, -1)
      : unit.replace(/((?:met(?:er|re)|litre))s$/u, "$1");
  const symbol = namedUnits[singular] ?? singular;
  const [base, factor] = conversions.get(symbol) ?? [symbol, 1n];
  return { value: value * factor, unit: base };
}

const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

export function numberWord(word: string) {
  const n = small.indexOf(word);
  if (n >= 0) return String(n);
  const [ten, one, extra] = word.split(/[ -]/u);
  const base = tens.indexOf(ten);
  const digit = one ? small.indexOf(one) : 0;
  if (base >= 0 && extra === undefined && digit >= 0 && digit < 10)
    return String((base + 2) * 10 + digit);
}

export function elapsed(quantity: Quantity): Quantity {
  return quantity.unit === "day"
    ? { unit: "minute", value: quantity.value * 1440n }
    : quantity;
}

export function parseQuantity(text: string): Quantity | null {
  text = text.replace(
    /^([a-z]+(?:[ -][a-z]+)?) (?=(?:minutes?|hours?|days?|weeks?)$)/u,
    (prefix, word: string) => (numberWord(word) ?? prefix.trim()) + " ",
  );
  const prefixed = currencyPrefix.exec(text);
  if (prefixed) return quantity(prefixed[2], prefixed[1].toUpperCase());
  const suffixed = currencySuffix.exec(text);
  if (suffixed) return quantity(suffixed[1], suffixed[2].toUpperCase());
  const measured = measurement.exec(text);
  return measured ? quantity(measured[1], measured[2] ?? "") : null;
}
