/** Test-only reset hooks that production code may neither import nor call. */
export const TEST_RESET_HOOKS = new Set([
  '_setDefaultMatchStoreForTests',
  '_resetDefaultMatchStore',
  '_resetDefaultPlayerStore',
]);
