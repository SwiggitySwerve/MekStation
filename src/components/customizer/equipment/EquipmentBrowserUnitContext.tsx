import React, { createContext, useContext, useMemo } from 'react';

import { UnitStoreContext, useUnitStore } from '@/stores/useUnitStore';

import type { UnitStats } from '../shared/UnitInfoBanner';

import { WithMechBuild } from '../shared/MechBuildContext';
import {
  countCatalogMounts,
  getCatalogCapacity,
} from './EquipmentBrowser.model';

interface CatalogUnitContext {
  remainingWeight: number;
  remainingSlots: number;
  /** The unit's tonnage, for the at-limit reason. */
  tonnage?: number;
  mountedCounts: ReadonlyMap<string, number>;
}

export const EquipmentBrowserUnitContext =
  createContext<CatalogUnitContext | null>(null);

function MechCatalogContext({
  children,
  stats,
}: {
  children: React.ReactNode;
  stats: UnitStats;
}) {
  const equipment = useUnitStore((state) => state.equipment);
  const mountedCounts = useMemo(
    () => countCatalogMounts(equipment),
    [equipment],
  );
  const value = { ...getCatalogCapacity(stats), mountedCounts };
  return (
    <EquipmentBrowserUnitContext.Provider value={value}>
      {children}
    </EquipmentBrowserUnitContext.Provider>
  );
}

export function EquipmentBrowserUnitProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const unitStore = useContext(UnitStoreContext);
  return unitStore ? (
    <WithMechBuild>
      {({ stats }) => (
        <MechCatalogContext stats={stats}>{children}</MechCatalogContext>
      )}
    </WithMechBuild>
  ) : (
    <>{children}</>
  );
}
