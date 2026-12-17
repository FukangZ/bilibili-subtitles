export function normalizeCover(value: unknown): string | undefined {
  const cover = optionalString(value);
  if (cover === undefined) return undefined;
  return cover.startsWith("//") ? `https:${cover}` : cover;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function optionalPositiveInteger(value: unknown): number | undefined {
  const number = numericValue(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

export function optionalNonNegativeInteger(value: unknown): number | undefined {
  const number = numericValue(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function numericValue(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return NaN;
}
