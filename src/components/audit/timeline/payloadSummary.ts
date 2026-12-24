/** The recorded values a player can read, in the order they are said. */
const READABLE: Readonly<Record<string, (value: string) => string>> = {
  name: (value) => value,
  skill: (value) => value,
  amount: (value) => value,
  damage: (value) => `${value} damage`,
  location: (value) => value,
  result: (value) => value,
  reason: (value) => value,
};

/** An event's own sentence, or what it records in plain words; never an id. */
export function payloadSummary(payload: unknown): string {
  const values = (payload ?? {}) as Readonly<Record<string, unknown>>;
  if (typeof values.message === 'string') return values.message;
  return Object.entries(READABLE)
    .filter(([key]) => ['string', 'number'].includes(typeof values[key]))
    .map(([key, say]) => say(String(values[key]).replaceAll('_', ' ')))
    .join(', ');
}
