import React from 'react';

import { useDeviceType } from '@/hooks/useDeviceType';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import { UnitSaveSummary } from './UnitSaveSummary';

/** The save state for a phone's checks panel; wide screens show it beside Save. */
export function usePhoneSaveDetails(): React.ReactElement | undefined {
  const { isMobile } = useDeviceType();
  const unitId = useTabManagerStore((state) => state.activeTabId);
  const unitType = useTabManagerStore(
    (state) => state.tabs.find((tab) => tab.id === unitId)?.unitType,
  );
  return isMobile && unitId ? (
    <div className="py-3">
      <UnitSaveSummary unitId={unitId} unitType={unitType} />
    </div>
  ) : undefined;
}
