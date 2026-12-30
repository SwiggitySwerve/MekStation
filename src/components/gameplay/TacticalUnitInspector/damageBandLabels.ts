import type { DamageBand } from '@/types/gameplay/TacticalInspectorInterfaces';

/** Shared with the recorded roster check, which runs outside the browser. */
export const TARGET_BAND_LABEL: Record<DamageBand, string> = {
  pristine: 'Pristine',
  'lightly-damaged': 'Lightly Damaged',
  'moderately-damaged': 'Moderately Damaged',
  'heavily-damaged': 'Heavily Damaged',
  crippled: 'Crippled',
};
