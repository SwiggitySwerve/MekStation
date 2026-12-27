/** Dice in order; asking for one more than given fails the test. */
export const dice = (faces: number[]) => () => {
  const face = faces.shift();
  if (face === undefined) throw new Error('The test ran out of dice');
  return face;
};
