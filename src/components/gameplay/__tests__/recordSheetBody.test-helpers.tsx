import { render } from '@testing-library/react';
import React from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';

const OWN = 'unit-player-1';

/** The live record sheet of the demo battle's first own unit. */
export function renderSheet(
  stateOverrides: Record<string, unknown> = {},
  weapons?: readonly IWeaponStatus[],
) {
  const session = createDemoSession();
  const unit = session.units.find((candidate) => candidate.id === OWN)!;
  const state = { ...session.currentState.units[OWN], ...stateOverrides };
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={state}
      selectedUnitInfo={{ name: unit.name, side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      unitWeapons={weapons ? { [OWN]: weapons } : createDemoWeapons()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}
