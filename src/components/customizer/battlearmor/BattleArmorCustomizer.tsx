/**
 * Battle Armor Customizer Component
 *
 * Main component for customizing Battle Armor units.
 * Tab set is data-driven from BATTLE_ARMOR_TABS registry — construction
 * proposals wire real content by updating the registry, not this file.
 */

import React, { useMemo } from 'react';
import { StoreApi, useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { BATTLE_ARMOR_TABS } from '@/components/customizer/shared/tabRegistry';
import {
  editorStatsClass,
  nonMechPanelProps,
} from '@/components/customizer/tabs/customizerTabPanel';
import { FamilySectionBar } from '@/components/customizer/tabs/FamilySectionBar';
import { useCustomizerTabShell } from '@/components/customizer/tabs/useCustomizerTabShell';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import {
  BattleArmorStoreContext,
  BattleArmorStore,
} from '@/stores/useBattleArmorStore';
import {
  getBattleArmorMaxTrooperMassKg,
  validateTrooperMass,
} from '@/utils/construction/battlearmor/mass';

import { focusFamilyBuildField } from '../shared/familyBuildGuidance';
import { FamilyBuildStatus } from '../shared/FamilyBuildStatus';
import { budgetText, StatusItem, UnitStatusBar } from '../tabs/StatusItem';
import {
  getBattleArmorBuildGuidance,
  type BattleArmorGuidanceInput,
} from './battleArmorBuildGuidance';
import { BattleArmorDiagram } from './BattleArmorDiagram';

// =============================================================================
// Types
// =============================================================================

/** Tab ids available in the Battle Armor customizer */
export type BattleArmorTabId =
  | 'overview'
  | 'chassis'
  | 'squad'
  | 'manipulators'
  | 'modularWeapons'
  | 'apWeapons'
  | 'jumpUMU'
  | 'preview'
  | 'fluff';

interface BattleArmorCustomizerProps {
  /** Battle Armor store instance */
  store: StoreApi<BattleArmorStore>;
  /** Initial tab to display */
  initialTab?: BattleArmorTabId;
  /** Callback when tab changes */
  onTabChange?: (tabId: BattleArmorTabId) => void;
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Main Battle Armor customizer with registry-driven tabbed interface.
 *
 * Battle Armor tabs have no visibleWhen predicates in the current registry,
 * so state passed to the hook is an empty object.
 */
export function BattleArmorCustomizer({
  store,
  initialTab = 'chassis',
  onTabChange,
  readOnly = false,
  className = '',
}: BattleArmorCustomizerProps): React.ReactElement {
  const squadSize = useStore(store, (s) => s.squadSize);
  const weightClass = useStore(store, (s) => s.weightClass);
  const weightPerTrooper = useStore(store, (s) => s.weightPerTrooper);
  const armor = useStore(store, (s) => s.armorPerTrooper);
  const groundMP = useStore(store, (s) => s.groundMP);
  const jumpMP = useStore(store, (s) => s.jumpMP);
  const umuMP = useStore(store, (s) => s.umuMP);
  const bv = useStore(store, (s) => s.bvBreakdown?.final);
  const unitName = useStore(store, (s) => s.chassis);
  const { isReady: catalogReady } = useEquipmentRegistry();
  const guidanceInput = useStore(
    store,
    useShallow(
      (s): Omit<BattleArmorGuidanceInput, 'catalogReady'> => ({
        squadSize: s.squadSize,
        techBase: s.techBase,
        weightClass: s.weightClass,
        baArmorType: s.baArmorType,
        armorPerTrooper: s.armorPerTrooper,
        groundMP: s.groundMP,
        jumpMP: s.jumpMP,
        umuMP: s.umuMP,
        motionType: s.motionType,
        hasMechanicalJumpBoosters: s.hasMechanicalJumpBoosters,
        weightPerTrooper: s.weightPerTrooper,
        chassisType: s.chassisType,
        techBaseMode: s.techBaseMode,
        equipment: s.equipment,
        hasTurretMount: s.hasTurretMount,
        turretSize: s.turretSize,
      }),
    ),
  );
  const guidance = useMemo(
    () => getBattleArmorBuildGuidance({ ...guidanceInput, catalogReady }),
    [guidanceInput, catalogReady],
  );
  const maxMassKg = getBattleArmorMaxTrooperMassKg(weightClass);
  const trooperMassValidation = validateTrooperMass(
    weightPerTrooper,
    weightClass,
  );
  const weightFinite = Number.isFinite(weightPerTrooper);
  const { tabBarProps, activeTab, TabComponent } = useCustomizerTabShell({
    specs: BATTLE_ARMOR_TABS,
    state: {},
    initialTab,
    onTabChange,
  });

  return (
    <BattleArmorStoreContext.Provider value={store}>
      <div
        data-testid="battlearmor-customizer"
        className={`flex h-full flex-col ${className}`}
      >
        <UnitStatusBar fiveColumns className={editorStatsClass(activeTab)}>
          <StatusItem label="Troopers" value={squadSize} />
          <StatusItem
            label={
              <>
                Weight/
                <wbr />
                Trooper
              </>
            }
            {...(weightFinite && Number.isFinite(maxMassKg)
              ? {
                  ...budgetText(
                    weightPerTrooper.toLocaleString('en-US'),
                    `${maxMassKg.toLocaleString('en-US')} kg`,
                  ),
                  fill: weightPerTrooper / maxMassKg,
                }
              : {
                  value: weightFinite
                    ? `${weightPerTrooper} kg`
                    : 'Unavailable',
                })}
            status={!trooperMassValidation.isValid ? 'error' : 'normal'}
          />
          <StatusItem
            label={
              <>
                Armor/
                <wbr />
                Trooper
              </>
            }
            value={armor}
          />
          <StatusItem
            label="Movement"
            value={`${groundMP}/${jumpMP}J/${umuMP}U`}
          />
          <StatusItem
            label="BV"
            value={bv ?? 'Unavailable'}
            status={bv === undefined ? 'warning' : 'normal'}
          />
        </UnitStatusBar>
        <FamilySectionBar
          {...tabBarProps}
          readOnly={readOnly}
          checks={
            <FamilyBuildStatus
              familyLabel="Battle Armor"
              unitName={unitName}
              issues={guidance}
              onNavigate={(field) => {
                tabBarProps.onTabChange(field.tabId);
                focusFamilyBuildField(field);
              }}
            />
          }
        />

        {/* Main Content Area */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Tab Content */}
          <div {...nonMechPanelProps(activeTab)}>
            {TabComponent && <TabComponent readOnly={readOnly} />}
          </div>

          {/* Diagram side panel (large screens) */}
          <div className="border-border-theme bg-surface-base hidden w-64 overflow-auto border-l p-4 lg:block">
            <h3 className="text-text-theme-primary mb-3 text-sm font-semibold">
              Squad Overview
            </h3>
            <BattleArmorDiagram />
          </div>
        </div>
      </div>
    </BattleArmorStoreContext.Provider>
  );
}
