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

/**
 * What an event records, each value under its key: its own sentence alone, or
 * its values in plain words; never an id.
 */
export function payloadFacts(
  payload: unknown,
): readonly (readonly [key: string, words: string])[] {
  const values = (payload ?? {}) as Readonly<Record<string, unknown>>;
  if (typeof values.message === 'string') return [['message', values.message]];
  return Object.entries(READABLE)
    .filter(([key]) => ['string', 'number'].includes(typeof values[key]))
    .map(([key, say]) => [key, say(String(values[key]).replaceAll('_', ' '))]);
}

/** The same as one text. */
export function payloadSummary(payload: unknown): string {
  return payloadFacts(payload)
    .map(([, words]) => words)
    .join(', ');
}
