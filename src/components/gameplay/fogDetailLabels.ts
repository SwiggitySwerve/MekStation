import type { FogDetail } from '@/types/gameplay/FogView';

/** How the screens name what a side knows of a unit, from least to most. */
export const FOG_DETAIL_LABEL: Readonly<Record<FogDetail, string>> = {
  contact: 'Position',
  identified: 'Rough Condition',
  exact: 'Everything',
};
