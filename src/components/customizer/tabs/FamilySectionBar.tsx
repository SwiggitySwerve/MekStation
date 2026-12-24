/**
 * The bar under the numbers of a vehicle, aerospace, ProtoMech, Battle Armor,
 * infantry or capital ship: its section tabs, and its checks at the end. On a
 * phone it also carries the save state, which the header has no room for.
 */
import React from 'react';

import { useTabManagerStore } from '@/stores/useTabManagerStore';

import styles from '../CustomizerWorkbench.module.css';
import { BrowserDraftStatus } from '../shared/BrowserDraftStatus';
import { UnitSaveSummary } from '../shared/UnitSaveSummary';
import { CustomizerTabs } from './CustomizerTabs';

interface FamilySectionBarProps extends Omit<
  React.ComponentProps<typeof CustomizerTabs>,
  'className'
> {
  readonly checks?: React.ReactNode;
}

export function FamilySectionBar({
  checks,
  ...tabs
}: FamilySectionBarProps): React.ReactElement {
  const unitId = useTabManagerStore((state) => state.activeTabId);
  const unitType = useTabManagerStore(
    (state) => state.tabs.find((tab) => tab.id === unitId)?.unitType,
  );
  return (
    <>
      <div
        className={`${styles.sectionBar} bg-surface-base border-border-theme flex h-[45px] shrink-0 items-center gap-1 border-b px-1 sm:px-0`}
      >
        <CustomizerTabs {...tabs} spread className="min-w-0 flex-1" />
        {unitId && (
          <div className="hidden max-w-64 min-w-0 shrink px-2 sm:block md:hidden">
            <UnitSaveSummary unitId={unitId} unitType={unitType} />
          </div>
        )}
        {checks && (
          // Wide screens: the checks stand over the side panel, whose divider
          // they continue.
          <div className="border-border-theme-subtle flex shrink-0 items-center self-stretch md:w-64 md:border-l md:px-2">
            {checks}
          </div>
        )}
      </div>
      {unitId && (
        <BrowserDraftStatus
          unitId={unitId}
          unitType={unitType}
          compact
          onlyWhenFailed
          className="shrink-0 border-b border-red-400/40 bg-red-500/10 px-3 text-xs sm:hidden"
        />
      )}
    </>
  );
}
