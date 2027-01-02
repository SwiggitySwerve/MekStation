/** Each name once, with its count where it stands more than once. */
export function countedNames(names: readonly string[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return Array.from(counts, ([name, count]) =>
    count > 1 ? `${name} (${count})` : name,
  );
}
