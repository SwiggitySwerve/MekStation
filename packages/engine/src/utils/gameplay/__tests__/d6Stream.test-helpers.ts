/** The listed dice, then ones. */
export function d6Stream(dice: readonly number[]): () => number {
  let index = 0;
  return () => dice[index++] ?? 1;
}

/** The listed dice, one per call; throws once they run out. */
export function scriptedD6(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    if (index >= values.length) {
      throw new Error(`Scripted roller exhausted after ${values.length} rolls`);
    }
    return values[index++];
  };
}
