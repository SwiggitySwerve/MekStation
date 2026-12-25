/**
 * Customizer Type Descriptor Registry — SINGLE SOURCE OF TRUTH for everything
 * the customizer dispatches by `UnitType`.
 *
 * Before this module, independent surfaces each carried their own
 * `switch (unitType)` / per-type `if` ladder — `UnitTypeRouter` and the
 * `*ForType` dispatchers (`OverviewTabForType`, `PreviewTabForType`). Nothing tied them
 * together, so a unit type could be wired in one ladder and missing/stale in
 * another — the exact bug class that crashed non-mech customizers with
 * `useUnitStore must be used within a UnitStoreProvider`.
 *
 * Now every unit type maps to one `CustomizerTypeDescriptor`. The router and the
 * dispatchers are thin lookups into this registry; adding a unit type is one
 * descriptor registration and a missing field is a TypeScript compile error.
 *
 * The registry is built lazily on first access. `tabRegistry.tsx` imports the
 * `*ForType` dispatchers and those import this module back — a require cycle.
 * Building the descriptor array at module-evaluation time would capture
 * half-initialised component bindings; a lazy memoised build runs only after
 * every module in the cycle has fully evaluated.
 */

import type { StoreApi } from 'zustand';

import React, { useMemo } from 'react';

import type { ActiveTabInfo } from '@/stores/UnitStoreProvider';
import type { AerospaceStore } from '@/stores/useAerospaceStore';
import type { BattleArmorStore } from '@/stores/useBattleArmorStore';
import type { InfantryStore } from '@/stores/useInfantryStore';
import type { ProtoMechStore } from '@/stores/useProtoMechStore';
import type { TabInfo } from '@/stores/useTabManagerStore';
import type { VehicleStore } from '@/stores/useVehicleStore';

import { ErrorBoundary } from '@/components/common';
import {
  type CustomizerRouteTabId,
  DEFAULT_TAB,
  isMechTabId,
} from '@/hooks/useCustomizerRouter';
import {
  getAerospaceStore,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import {
  getBattleArmorStore,
  hydrateOrCreateBattleArmor,
} from '@/stores/battleArmorStoreRegistry';
import {
  getInfantryStore,
  hydrateOrCreateInfantry,
} from '@/stores/infantryStoreRegistry';
import {
  getProtoMechStore,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { UnitStoreProvider } from '@/stores/UnitStoreProvider';
import { AerospaceStoreContext } from '@/stores/useAerospaceStore';
import { BattleArmorStoreContext } from '@/stores/useBattleArmorStore';
import { InfantryStoreContext } from '@/stores/useInfantryStore';
import { ProtoMechStoreContext } from '@/stores/useProtoMechStore';
import { VehicleStoreContext } from '@/stores/useVehicleStore';
import {
  getVehicleStore,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { TabSpec } from './TabSpec';

import { AerospaceArmorDiagram } from '../aerospace/AerospaceArmorDiagram';
import {
  AerospaceCustomizer,
  type AerospaceTabId,
} from '../aerospace/AerospaceCustomizer';
import { AerospacePreviewTab } from '../aerospace/AerospacePreviewTab';
import {
  BattleArmorCustomizer,
  type BattleArmorTabId,
} from '../battlearmor/BattleArmorCustomizer';
import { BattleArmorPipGrid } from '../battlearmor/BattleArmorPipGrid';
import { BattleArmorPreviewTab } from '../battlearmor/BattleArmorPreviewTab';
import {
  CAPITAL_SHIP_TABS,
  CapitalArmorPanel,
  CapitalOverviewPanel,
  CapitalRecordSheetPreview,
  CapitalShipShell,
} from '../capital/CapitalShipCustomizer';
import { CustomizerLoadingSkeleton } from '../CustomizerLoadingSkeleton';
import {
  InfantryCustomizer,
  type InfantryTabId,
} from '../infantry/InfantryCustomizer';
import { InfantryPlatoonCounter } from '../infantry/InfantryPlatoonCounter';
import { InfantryPreviewTab } from '../infantry/InfantryPreviewTab';
import { ProtoMechArmorDiagram } from '../protomech/ProtoMechArmorDiagram';
import {
  ProtoMechCustomizer,
  type ProtoMechTabId,
} from '../protomech/ProtoMechCustomizer';
import { ProtoMechPreviewTab } from '../protomech/ProtoMechPreviewTab';
import {
  AerospaceOverviewTab,
  BattleArmorOverviewTab,
  InfantryOverviewTab,
  ProtoMechOverviewTab,
  VehicleOverviewTab,
} from '../tabs/NonMechOverviewTabs';
import { OverviewTab } from '../tabs/OverviewTab';
import { PreviewTab } from '../tabs/PreviewTab';
import { UnitEditorWithRouting } from '../UnitEditorWithRouting';
import { VehicleArmorDiagram } from '../vehicle/VehicleArmorDiagram';
import {
  VehicleCustomizer,
  type VehicleTabId,
} from '../vehicle/VehicleCustomizer';
import { VehiclePreviewTab } from '../vehicle/VehiclePreviewTab';
import { CustomizerCatalogBoundary } from './CustomizerCatalogBoundary';
import { MechLoadingDiagram } from './MechLoadingDiagram';
import { tabInFamily } from './tabInFamily';
import { getTabSpecsForUnitType } from './tabRegistry';

// =============================================================================
// Public prop shapes — the supersets the four dispatchers pass through
// =============================================================================

/** Props the active customizer shell receives from `UnitTypeRouter`. */
export interface CustomizerShellProps {
  /** The active customizer tab (unit identity + type). */
  activeTab: TabInfo;
  /** The sub-tab the address names; it may belong to another unit family. */
  activeTabId: CustomizerRouteTabId;
  /** Puts the chosen sub-tab in the address. */
  onTabChange: (tabId: CustomizerRouteTabId) => void;
}

/** Props the Overview-tab dispatcher forwards to a descriptor's Overview. */
export interface DispatchedOverviewProps {
  unitType: UnitType;
  readOnly?: boolean;
  className?: string;
}

/** Props the Preview-tab dispatcher forwards to a descriptor's Preview. */
export interface DispatchedPreviewProps {
  _readOnly?: boolean;
  className?: string;
}

/** Props the armor-diagram dispatcher forwards to a descriptor's diagram. */
export interface DispatchedArmorDiagramProps {
  className?: string;
}

// =============================================================================
// Descriptor interface
// =============================================================================

/**
 * Everything the customizer needs to render one unit-type family. One
 * descriptor per family; `getCustomizerDescriptor` resolves a `UnitType` to it.
 */
export interface CustomizerTypeDescriptor {
  /** Every `UnitType` value this descriptor serves. */
  readonly unitTypes: readonly UnitType[];
  /** Human label — used for ErrorBoundary names and debugging. */
  readonly label: string;
  /** Registry tab set for this unit-type family. */
  readonly tabs: TabSpec<unknown>[];
  /** Full customizer shell: hydrates the store, mounts provider + customizer. */
  readonly Shell: React.ComponentType<CustomizerShellProps>;
  /** Component rendered by `OverviewTabForType`. */
  readonly OverviewComponent: React.ComponentType<DispatchedOverviewProps>;
  /** Component rendered by `PreviewTabForType`. */
  readonly PreviewComponent: React.ComponentType<DispatchedPreviewProps>;
  /**
   * Armor diagram the non-mech shell shows while the catalog loads. Absent for
   * BattleMechs, whose shell uses `MechLoadingDiagram`.
   */
  readonly ArmorDiagramComponent?: React.ComponentType<DispatchedArmorDiagramProps>;
}

// =============================================================================
// Shell builders
// =============================================================================

/**
 * Build the customizer shell shared by every non-mech unit type: hydrate the
 * per-type store, then mount it in its store context with the customizer. This
 * is the consolidation of the five byte-identical blocks that lived in
 * `UnitTypeRouter`.
 */
function createNonMechShell<S, T extends CustomizerRouteTabId>(config: {
  label: string;
  getStore: (id: string) => StoreApi<S> | undefined;
  hydrateOrCreate: (id: string, tab: TabInfo) => StoreApi<S>;
  StoreContext: React.Context<StoreApi<S> | null>;
  Customizer: React.ComponentType<{
    store: StoreApi<S>;
    initialTab?: T;
    onTabChange?: (tabId: T) => void;
    className?: string;
  }>;
}): React.FC<CustomizerShellProps> {
  const { label, getStore, hydrateOrCreate, StoreContext, Customizer } = config;

  function NonMechShell({
    activeTab,
    activeTabId,
    onTabChange,
  }: CustomizerShellProps): React.ReactElement {
    // Reuse a registered store for this unit id, else hydrate/create one.
    const store = useMemo(
      () => getStore(activeTab.id) ?? hydrateOrCreate(activeTab.id, activeTab),
      [activeTab],
    );
    const descriptor = getCustomizerDescriptor(activeTab.unitType);
    const Diagram = descriptor.ArmorDiagramComponent;
    return (
      <ErrorBoundary key={activeTab.id} componentName={label}>
        <StoreContext.Provider value={store}>
          <CustomizerCatalogBoundary
            family={activeTab.unitType}
            tabs={descriptor.tabs}
            diagram={Diagram && <Diagram />}
          >
            <Customizer
              store={store}
              // One of this family's own tabs: its opening tab is one too.
              initialTab={
                tabInFamily(
                  descriptor.tabs,
                  activeTab.unitType,
                  activeTabId,
                ) as T
              }
              onTabChange={onTabChange}
              className="flex-1"
            />
          </CustomizerCatalogBoundary>
        </StoreContext.Provider>
      </ErrorBoundary>
    );
  }
  NonMechShell.displayName = `${label}Shell`;
  return NonMechShell;
}

/**
 * The BattleMech shell. Unlike the non-mech shells it uses the async-hydrating
 * `UnitStoreProvider` (with a loading fallback) and `UnitEditorWithRouting`
 * rather than a `store`-prop customizer — so it is a bespoke component, not a
 * `createNonMechShell` instance.
 */
function MechShell({
  activeTab,
  activeTabId,
  onTabChange,
}: CustomizerShellProps): React.ReactElement {
  const mechActiveTab: ActiveTabInfo = {
    id: activeTab.id,
    name: activeTab.name,
    tonnage: activeTab.tonnage,
    techBase: activeTab.techBase,
  };
  return (
    <ErrorBoundary componentName="BattleMechEditor">
      <UnitStoreProvider
        activeTab={mechActiveTab}
        fallback={<CustomizerLoadingSkeleton label="Loading unit" />}
      >
        <CustomizerCatalogBoundary
          family={activeTab.unitType}
          tabs={getCustomizerDescriptor(activeTab.unitType).tabs}
          diagram={<MechLoadingDiagram />}
        >
          <UnitEditorWithRouting
            key={activeTab.id}
            activeTabId={isMechTabId(activeTabId) ? activeTabId : DEFAULT_TAB}
            onTabChange={onTabChange}
          />
        </CustomizerCatalogBoundary>
      </UnitStoreProvider>
    </ErrorBoundary>
  );
}
MechShell.displayName = 'MechShell';

// =============================================================================
// Lazy descriptor registry
// =============================================================================

let DESCRIPTORS: CustomizerTypeDescriptor[] | null = null;
let MECH_DESCRIPTOR: CustomizerTypeDescriptor | null = null;

/** Build the descriptor array once, after the require cycle has settled. */
function buildDescriptors(): CustomizerTypeDescriptor[] {
  const mech: CustomizerTypeDescriptor = {
    unitTypes: [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
    ],
    label: 'BattleMech',
    tabs: getTabSpecsForUnitType(UnitType.BATTLEMECH),
    Shell: MechShell,
    OverviewComponent: OverviewTab,
    PreviewComponent: PreviewTab,
  };
  MECH_DESCRIPTOR = mech;

  const vehicle: CustomizerTypeDescriptor = {
    unitTypes: [UnitType.VEHICLE, UnitType.VTOL, UnitType.SUPPORT_VEHICLE],
    label: 'Vehicle',
    tabs: getTabSpecsForUnitType(UnitType.VEHICLE),
    Shell: createNonMechShell<VehicleStore, VehicleTabId>({
      label: 'VehicleCustomizer',
      getStore: getVehicleStore,
      hydrateOrCreate: (id, tab) =>
        hydrateOrCreateVehicle(id, {
          name: tab.name,
          tonnage: tab.tonnage,
          techBase: tab.techBase,
          unitType: tab.unitType as
            | UnitType.VEHICLE
            | UnitType.VTOL
            | UnitType.SUPPORT_VEHICLE,
        }),
      StoreContext: VehicleStoreContext,
      Customizer: VehicleCustomizer,
    }),
    OverviewComponent: VehicleOverviewTab,
    PreviewComponent: VehiclePreviewTab,
    ArmorDiagramComponent: VehicleArmorDiagram,
  };

  const aerospace: CustomizerTypeDescriptor = {
    unitTypes: [
      UnitType.AEROSPACE,
      UnitType.CONVENTIONAL_FIGHTER,
      UnitType.SMALL_CRAFT,
    ],
    label: 'Aerospace',
    tabs: getTabSpecsForUnitType(UnitType.AEROSPACE),
    Shell: createNonMechShell<AerospaceStore, AerospaceTabId>({
      label: 'AerospaceCustomizer',
      getStore: getAerospaceStore,
      hydrateOrCreate: (id, tab) =>
        hydrateOrCreateAerospace(id, {
          name: tab.name,
          tonnage: tab.tonnage,
          techBase: tab.techBase,
          isConventional: tab.unitType === UnitType.CONVENTIONAL_FIGHTER,
          isSmallCraft: tab.unitType === UnitType.SMALL_CRAFT,
        }),
      StoreContext: AerospaceStoreContext,
      Customizer: AerospaceCustomizer,
    }),
    OverviewComponent: AerospaceOverviewTab,
    PreviewComponent: AerospacePreviewTab,
    ArmorDiagramComponent: AerospaceArmorDiagram,
  };

  const battleArmor: CustomizerTypeDescriptor = {
    unitTypes: [UnitType.BATTLE_ARMOR],
    label: 'BattleArmor',
    tabs: getTabSpecsForUnitType(UnitType.BATTLE_ARMOR),
    Shell: createNonMechShell<BattleArmorStore, BattleArmorTabId>({
      label: 'BattleArmorCustomizer',
      getStore: getBattleArmorStore,
      hydrateOrCreate: (id, tab) =>
        hydrateOrCreateBattleArmor(id, {
          name: tab.name,
          techBase: tab.techBase,
        }),
      StoreContext: BattleArmorStoreContext,
      Customizer: BattleArmorCustomizer,
    }),
    OverviewComponent: BattleArmorOverviewTab,
    PreviewComponent: BattleArmorPreviewTab,
    ArmorDiagramComponent: BattleArmorPipGrid,
  };

  const infantry: CustomizerTypeDescriptor = {
    unitTypes: [UnitType.INFANTRY],
    label: 'Infantry',
    tabs: getTabSpecsForUnitType(UnitType.INFANTRY),
    Shell: createNonMechShell<InfantryStore, InfantryTabId>({
      label: 'InfantryCustomizer',
      getStore: getInfantryStore,
      hydrateOrCreate: (id, tab) =>
        hydrateOrCreateInfantry(id, {
          name: tab.name,
          techBase: tab.techBase,
        }),
      StoreContext: InfantryStoreContext,
      Customizer: InfantryCustomizer,
    }),
    OverviewComponent: InfantryOverviewTab,
    PreviewComponent: InfantryPreviewTab,
    ArmorDiagramComponent: InfantryPlatoonCounter,
  };

  const protoMech: CustomizerTypeDescriptor = {
    unitTypes: [UnitType.PROTOMECH],
    label: 'ProtoMech',
    tabs: getTabSpecsForUnitType(UnitType.PROTOMECH),
    Shell: createNonMechShell<ProtoMechStore, ProtoMechTabId>({
      label: 'ProtoMechCustomizer',
      getStore: getProtoMechStore,
      hydrateOrCreate: (id, tab) =>
        hydrateOrCreateProtoMech(id, {
          name: tab.name,
          tonnage: tab.tonnage,
        }),
      StoreContext: ProtoMechStoreContext,
      Customizer: ProtoMechCustomizer,
    }),
    OverviewComponent: ProtoMechOverviewTab,
    PreviewComponent: ProtoMechPreviewTab,
    ArmorDiagramComponent: ProtoMechArmorDiagram,
  };

  // Read-only: a frozen view per tab, no store and no edit controls (UL-14).
  const capitalShip: CustomizerTypeDescriptor = {
    unitTypes: [
      UnitType.DROPSHIP,
      UnitType.JUMPSHIP,
      UnitType.WARSHIP,
      UnitType.SPACE_STATION,
    ],
    label: 'CapitalShip',
    tabs: CAPITAL_SHIP_TABS,
    Shell: CapitalShipShell,
    OverviewComponent: CapitalOverviewPanel,
    PreviewComponent: CapitalRecordSheetPreview,
    ArmorDiagramComponent: CapitalArmorPanel,
  };

  return [
    mech,
    vehicle,
    aerospace,
    battleArmor,
    infantry,
    protoMech,
    capitalShip,
  ];
}

/** Return the descriptor list, building it once on first access. */
export function getCustomizerDescriptors(): CustomizerTypeDescriptor[] {
  if (!DESCRIPTORS) {
    DESCRIPTORS = buildDescriptors();
  }
  return DESCRIPTORS;
}

/**
 * Resolve a `UnitType` to its descriptor. Any type not explicitly mapped falls
 * back to the BattleMech descriptor — identical to the pre-refactor `default:`
 * branch every dispatcher carried.
 */
export function getCustomizerDescriptor(
  unitType: UnitType,
): CustomizerTypeDescriptor {
  const descriptors = getCustomizerDescriptors();
  const match = descriptors.find((d) => d.unitTypes.includes(unitType));
  // MECH_DESCRIPTOR is assigned inside buildDescriptors(), which get
  // CustomizerDescriptors() guarantees has run.
  return match ?? MECH_DESCRIPTOR!;
}
