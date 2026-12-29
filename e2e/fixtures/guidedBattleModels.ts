/** The board assets expected from the stock pack, independent of the demo loader. */
export const DUEL_MODELS = ['urbanmech-original', 'uziel-uzl-2s'] as const;

export const LANCE_MODELS = [
  'beowulf-beo-12',
  'bishamon-bsn-3k',
  'catapult-original',
  'cyllaros-walker-configuration',
  'scorpion-original',
  ...DUEL_MODELS,
  'victor-original',
] as const;
