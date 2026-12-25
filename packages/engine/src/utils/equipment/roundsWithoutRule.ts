/**
 * The catalog's special artillery and mortar rounds whose rule no battle plays
 * yet. No picker and no campaign order offers them, and a design that has them
 * takes the field without them, so that a gun never fires one as a standard
 * shell. A round leaves this list with the change that builds its rule.
 */
const of = (kind: string) =>
  ['long-tom', 'sniper', 'thumper'].map((gun) => `${kind}-${gun}-ammo`);

export const ROUNDS_WITHOUT_RULE: ReadonlySet<string> = new Set([
  ...['smoke', 'cluster', 'flechette', 'copperhead', 'fascam'].flatMap(of),
  'arrow-iv-smoke-ammo',
  'clan-arrow-iv-smoke-ammo',
  ...[1, 2, 4, 8].map((size) => `is-ammo-sg-mortar-${size}`),
]);
