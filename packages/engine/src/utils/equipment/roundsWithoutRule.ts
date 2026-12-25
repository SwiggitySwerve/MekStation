/**
 * The catalog's special artillery and mortar rounds that no battle plays yet.
 * No picker and no campaign order offers them, and a design that has them takes
 * the field without them, so that a gun never fires one as a standard shell. A
 * round leaves this list with the change that builds its rule.
 */
export const ROUNDS_WITHOUT_RULE: ReadonlySet<string> = new Set([
  // Its rule is built, but the catalog has no standard round of this size to
  // carry beside it (docs/OPEN-WORK.md, TAG and Narc leftovers).
  'is-ammo-sg-mortar-4',
]);
