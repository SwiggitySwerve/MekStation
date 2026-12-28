/**
 * Infantry Customizer Component
 *
 * Main component for customizing Infantry platoons.
 * Tab set is data-driven from INFANTRY_TABS registry. The Field Guns tab is
 * automatically hidden for Jump and Mechanized platoons via a visibleWhen
 * predicate that reads infantryMotive from the store.
 */

import React, { useMemo, useState } from 'react';
import { StoreApi } from 'zustand';

import { INFANTRY_TABS } from '@/components/customizer/shared/tabRegistry';
import { toCustomizerTabConfigs } from '@/components/customizer/shared/TabSpec';
import {
  editorStatsClass,
  nonMechPanelProps,
} from '@/components/customizer/tabs/customizerTabPanel';
import { FamilySectionBar } from '@/components/customizer/tabs/FamilySectionBar';
import { useCustomizerTabs } from '@/hooks/useCustomizerTabs';
import {
  InfantryStoreContext,
  InfantryStore,
  useInfantryStore,
} from '@/stores/useInfantryStore';
import {
  calculatePlatoonStrength,
  computeInfantryStateCarryingWeight,
} from '@/unit-editor/infantryState';
import { platoonMovement } from '@/utils/construction/infantry/libraryMapping';
import { formatTons } from '@/utils/formatting';

import { focusFamilyBuildField } from '../shared/familyBuildGuidance';
import { FamilyBuildStatus } from '../shared/FamilyBuildStatus';
import { StatusItem, UnitStatusBar } from '../tabs/StatusItem';
import { getInfantryBuildGuidance } from './infantryBuildGuidance';
import { InfantryBVBreakdownDialog } from './InfantryBVBreakdownDialog';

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

  const { visibleSpecs, activeTab, setActiveTab } = useCustomizerTabs({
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
  const movement = useMemo(() => platoonMovement(state), [state]);
  const [bvDialogOpen, setBvDialogOpen] = useState(false);
  const fieldGunsTabVisible = visibleSpecs.some(
    (spec) => spec.id === 'fieldGuns',
  );
  const guidance = useMemo(
    () => getInfantryBuildGuidance(state, { fieldGunsTabVisible }),
    [state, fieldGunsTabVisible],
  );

  return (
    <div data-testid="infantry-customizer" className="flex h-full flex-col">
      <UnitStatusBar fiveColumns className={editorStatsClass(activeTab)}>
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
          value={`${movement.groundMP}/${movement.jumpMP}J/${movement.umuMP}U`}
        />
        {state.bvBreakdown ? (
          <button
            type="button"
            onClick={() => setBvDialogOpen(true)}
            className="hover:bg-surface-raised focus:ring-accent rounded-control min-h-11 !p-0 transition focus:ring-2 focus:outline-none"
            aria-label="Show Battle Value breakdown"
            data-testid="infantry-bv-status-item"
          >
            <StatusItem label="BV" value={state.bvBreakdown.final} />
          </button>
        ) : (
          <StatusItem
            label="BV"
            value="Unavailable"
            status="warning"
            title={state.bvUnavailableReason}
          />
        )}
      </UnitStatusBar>
      {/* Outside the bar, which lays out by counting its children. */}
      {bvDialogOpen && state.bvBreakdown && (
        <InfantryBVBreakdownDialog
          breakdown={state.bvBreakdown}
          onClose={() => setBvDialogOpen(false)}
        />
      )}
      <FamilySectionBar
        tabs={tabConfigs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        readOnly={readOnly}
        checks={
          <FamilyBuildStatus
            familyLabel="infantry"
            unitName={state.chassis}
            issues={guidance}
            onNavigate={(field) => {
              setActiveTab(field.tabId);
              focusFamilyBuildField(field);
            }}
          />
        }
      />

      {/* Main Content Area */}
      <div {...nonMechPanelProps(activeTab)}>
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
