/**
 * Vehicle Customizer Component
 *
 * Main component for customizing combat vehicles and VTOLs.
 * Tab set is data-driven from the VEHICLE_TABS registry — construction
 * proposals wire real content by updating the registry, not this file.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 3
 */

import React, { useEffect } from 'react';
import { StoreApi } from 'zustand';

import { VEHICLE_TABS } from '@/components/customizer/shared/tabRegistry';
import {
  nonMechPanelProps,
  focusTabPanel,
} from '@/components/customizer/tabs/customizerTabPanel';
import { CustomizerTabs } from '@/components/customizer/tabs/CustomizerTabs';
import { useCustomizerTabShell } from '@/components/customizer/tabs/useCustomizerTabShell';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { VehicleStoreContext, VehicleStore } from '@/stores/useVehicleStore';
import { rederiveVehicleCrew } from '@/stores/vehicleCrewDerivation';

import { VehicleDiagram } from './VehicleDiagram';
import { VehicleStatusBar } from './VehicleStatusBar';

// =============================================================================
// Types
// =============================================================================

/** Tab ids available in the vehicle customizer */
export type VehicleTabId =
  | 'overview'
  | 'structure'
  | 'armor'
  | 'turret'
  | 'equipment'
  | 'preview'
  | 'fluff';

interface VehicleCustomizerProps {
  /** Vehicle store instance */
  store: StoreApi<VehicleStore>;
  /** Initial tab to display */
  initialTab?: VehicleTabId;
  /** Callback when tab changes */
  onTabChange?: (tabId: VehicleTabId) => void;
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Main vehicle customizer with registry-driven tabbed interface.
 *
 * All vehicle tabs are defined in VEHICLE_TABS (tabRegistry.ts).
 * This component only handles layout, tab-state, and panel rendering.
 */
export function VehicleCustomizer({
  store,
  initialTab = 'structure',
  onTabChange,
  readOnly = false,
  className = '',
}: VehicleCustomizerProps): React.ReactElement {
  // Vehicle tabs have no visibleWhen predicates — pass an empty state object
  const { tabBarProps, activeTab, TabComponent } = useCustomizerTabShell({
    specs: VEHICLE_TABS,
    state: {},
    initialTab,
    onTabChange,
  });

  // A draft restored before the catalog was ready reads unknown crew; derive it
  // once the catalog is ready (crew-only, never an edit).
  const { isReady: catalogReady } = useEquipmentRegistry();
  useEffect(() => {
    if (catalogReady) rederiveVehicleCrew(store);
  }, [catalogReady, store]);

  return (
    <VehicleStoreContext.Provider value={store}>
      <div
        className={`flex h-full flex-col ${className}`}
        data-testid="vehicle-customizer"
      >
        {/* Status Bar */}
        <VehicleStatusBar
          preview={activeTab === 'preview'}
          onNavigate={(tabId) => {
            tabBarProps.onTabChange(tabId);
            focusTabPanel(tabId);
          }}
        >
          {/* Tab Bar */}
          <CustomizerTabs
            {...tabBarProps}
            readOnly={readOnly}
            data-testid="vehicle-tab-bar"
          />

          {/* Main Content Area */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Tab Content */}
            <div
              {...nonMechPanelProps(activeTab)}
              data-testid="vehicle-tab-content"
            >
              {TabComponent && <TabComponent readOnly={readOnly} />}
            </div>

            {/* Vehicle Diagram Sidebar (visible on large screens) */}
            <div className="border-border-theme bg-surface-base hidden w-64 overflow-auto border-l p-4 lg:block">
              <h3 className="text-text-theme-primary mb-3 text-sm font-semibold">
                Vehicle Overview
              </h3>
              <VehicleDiagram />
            </div>
          </div>
        </VehicleStatusBar>
      </div>
    </VehicleStoreContext.Provider>
  );
}

export default VehicleCustomizer;
