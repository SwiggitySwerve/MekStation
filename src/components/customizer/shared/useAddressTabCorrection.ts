import { useEffect } from 'react';

import type {
  CustomizerRouterResult,
  CustomizerRouteTabId,
} from '@/hooks/useCustomizerRouter';

/**
 * An address can name a tab the unit's editor does not have. The editor shows
 * another tab then, so the address takes that tab's name. `shownTabId` is null
 * while the unit of the address is not on screen yet.
 */
export function useAddressTabCorrection(
  {
    unitId,
    tabSegment,
    replaceTab,
  }: Pick<CustomizerRouterResult, 'unitId' | 'tabSegment' | 'replaceTab'>,
  shownTabId: CustomizerRouteTabId | null,
): void {
  useEffect(() => {
    if (!unitId || !shownTabId) return;
    if (tabSegment === null || tabSegment === shownTabId) return;
    replaceTab(unitId, shownTabId);
  }, [unitId, tabSegment, shownTabId, replaceTab]);
}
