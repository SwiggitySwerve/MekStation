/**
 * Infantry Customizer Component
 *
 * Main component for customizing Infantry platoons.
 * Tab set is data-driven from INFANTRY_TABS registry. The Field Guns tab is
 * automatically hidden for Jump and Mechanized platoons via a visibleWhen
 * predicate that reads infantryMotive from the store.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 5.2
 */

import React from 'react';
import { StoreApi } from 'zustand';

import { INFANTRY_TABS } from '@/components/customizer/shared/tabRegistry';
import { toCustomizerTabConfigs } from '@/components/customizer/shared/TabSpec';
import { CustomizerTabs } from '@/components/customizer/tabs/CustomizerTabs';
import { useCustomizerTabs } from '@/hooks/useCustomizerTabs';
import {
  calculatePlatoonStrength,
  computeInfantryStateCarryingWeight,
} from '@/stores/infantryState';
import {
  InfantryStoreContext,
  InfantryStore,
  useInfantryStore,
} from '@/stores/useInfantryStore';
import { formatTons } from '@/utils/formatting';

import { StatusItem } from '../tabs/StatusItem';

// =============================================================================
// Types
// =============================================================================

/** Tab ids available in the infantry customizer */
export type InfantryTabId =
  | 'overview'
  | 'platoon'
  | 'primaryWeapon'
  | 'secondaryWeapons'
  | 'fieldGuns'
  | 'specialization'
  | 'preview'
  | 'fluff';

interface InfantryCustomizerProps {
  /** Infantry store instance */
  store: StoreApi<InfantryStore>;
  /** Initial tab to display */
  initialTab?: InfantryTabId;
  /** Callback when tab changes */
  onTabChange?: (tabId: InfantryTabId) => void;
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Inner component (needs store context to read infantryMotive for Field Guns visibility)
// =============================================================================

interface InfantryCustomizerInnerProps {
  initialTab: InfantryTabId;
  onTabChange?: (tabId: InfantryTabId) => void;
  readOnly: boolean;
}

function InfantryCustomizerInner({
  initialTab,
  onTabChange,
  readOnly,
}: InfantryCustomizerInnerProps): React.ReactElement {
  // Read infantryMotive to drive the Field Guns tab visibility predicate
  const state = useInfantryStore((s) => s);
  const infantryMotive = state.infantryMotive;

  const { visibleSpecs, activeTab, setActiveTab, dirtyTabs, errorTabs } =
    useCustomizerTabs({
      specs: INFANTRY_TABS,
      state: { infantryMotive },
      initialTabId: initialTab,
      onTabChange: (tabId) => onTabChange?.(tabId as InfantryTabId),
    });

  const tabConfigs = toCustomizerTabConfigs(visibleSpecs);

  const activeSpec =
    visibleSpecs.find((s) => s.id === activeTab) ?? visibleSpecs[0];
  const TabComponent = activeSpec?.component;
  const carryingWeight = computeInfantryStateCarryingWeight(state);

  return (
    <div data-testid="infantry-customizer" className="flex h-full flex-col">
      <div className="bg-surface-base border-border-theme-subtle flex flex-wrap justify-between border-b">
        <StatusItem label="Troopers" value={calculatePlatoonStrength(state)} />
        <StatusItem
          label="Transport Wt"
          value={
            carryingWeight.available
              ? formatTons(carryingWeight.carryingTons, 1)
              : 'Unavailable'
          }
          status={carryingWeight.available ? 'normal' : 'warning'}
          title={carryingWeight.available ? undefined : carryingWeight.reason}
        />
        <StatusItem label="Protection" value={state.damageDivisor} />
        <StatusItem
          label="Movement"
          value={`${state.groundMP}/${state.jumpMP}J/${state.umuMP ?? 0}U`}
        />
        <StatusItem
          label="BV"
          value={state.bvBreakdown?.final ?? 'Unavailable'}
          status={state.bvBreakdown ? 'success' : 'warning'}
          title={state.bvUnavailableReason}
        />
      </div>
      {/* Tab Bar */}
      <CustomizerTabs
        tabs={tabConfigs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        readOnly={readOnly}
        dirtyTabs={dirtyTabs}
        errorTabs={errorTabs}
      />

      {/* Main Content Area */}
      <div
        className="flex-1 overflow-auto p-4"
        role="tabpanel"
        id={`tabpanel-${activeTab}`}
        aria-labelledby={activeTab}
      >
        {TabComponent && <TabComponent readOnly={readOnly} />}
      </div>
    </div>
  );
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Main Infantry customizer with registry-driven tabbed interface.
 *
 * Wraps InfantryCustomizerInner inside the store context so the inner
 * component can read infantryMotive for the Field Guns tab visibility predicate.
 */
export function InfantryCustomizer({
  store,
  initialTab = 'platoon',
  onTabChange,
  readOnly = false,
  className = '',
}: InfantryCustomizerProps): React.ReactElement {
  return (
    <InfantryStoreContext.Provider value={store}>
      <div className={`flex h-full flex-col ${className}`}>
        <InfantryCustomizerInner
          initialTab={initialTab}
          onTabChange={onTabChange}
          readOnly={readOnly}
        />
      </div>
    </InfantryStoreContext.Provider>
  );
}

export default InfantryCustomizer;
