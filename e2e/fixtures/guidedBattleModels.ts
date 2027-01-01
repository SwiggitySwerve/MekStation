/** The board assets expected from the stock pack, independent of the demo loader. */
export const DUEL_MODELS = ['urbanmech-original', 'uziel-original'] as const;

export const LANCE_MODELS = [
  'beowulf-original',
  'bishamon-original',
  'catapult-original',
  'cyllaros-original',
  'scorpion-original',
  ...DUEL_MODELS,
  'victor-original',
] as const;
