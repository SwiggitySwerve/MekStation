/** A die roller that goes through `values` and starts over after the last. */
export function makeDiceSequence(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}
