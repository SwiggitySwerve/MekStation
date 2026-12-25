import React from 'react';

import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import { librarySaveLabel, useLibrarySaveState } from '../UnitSaveStatus';

/** Prints what `useLibrarySaveState` reads for a unit, as a status element. */
export function LibraryStatusProbe({
  unitId,
  unitType,
}: {
  unitId: string;
  unitType?: UnitType;
}): React.ReactElement {
  const { state, version } = useLibrarySaveState(unitId, unitType);
  return <span role="status">{librarySaveLabel(state, version)}</span>;
}
