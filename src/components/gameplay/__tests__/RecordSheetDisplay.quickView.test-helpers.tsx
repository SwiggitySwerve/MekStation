import { screen } from '@testing-library/react';
import React, { useRef, useState } from 'react';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoSession,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameSide, type IUnitGameState } from '@/types/gameplay';

import { SheetHosts } from '../compactBattle/SheetNavigation';
import { RecordSheetDisplay } from '../RecordSheetDisplay';
import { OWN, platoonState } from './smallUnits.fixtures';

export function QuickView({
  infantry = false,
  order = false,
  mounts = 1,
  state,
  maxArmor = createDemoMaxArmor()[OWN],
  maxStructure = createDemoMaxStructure()[OWN],
}: {
  readonly infantry?: boolean;
  readonly order?: boolean;
  readonly mounts?: number;
  readonly state?: IUnitGameState;
  readonly maxArmor?: Record<string, number>;
  readonly maxStructure?: Record<string, number>;
}): React.ReactElement {
  const [heading, setHeading] = useState<HTMLDivElement | null>(null);
  const scrollBody = useRef<HTMLDivElement>(null);
  return (
    <section data-battle-panel="unit">
      <div ref={setHeading} data-testid="heading" />
      <div ref={scrollBody} data-testid="scroller">
        {order && (
          <div data-unit-order="">
            <select aria-label="C3" />
          </div>
        )}
        <SheetHosts.Provider value={{ heading, scrollBody }}>
          <RecordSheetDisplay
            unitName={infantry ? 'Foot Platoon' : 'Atlas AS7-D'}
            designation={infantry ? 'Foot Platoon' : 'Atlas AS7-D'}
            side={GameSide.Player}
            state={
              infantry
                ? platoonState(22)
                : (state ?? createDemoSession().currentState.units[OWN])
            }
            maxArmor={maxArmor}
            maxStructure={maxStructure}
            weapons={
              infantry
                ? []
                : Array.from({ length: mounts }, (_, index) => ({
                    ...createDemoWeapons()[OWN][0],
                    id: index ? 'pulse-' + index : 'pulse',
                    name: 'ER Medium Pulse Laser',
                    location: 'right_arm',
                    ammoRemaining: undefined,
                  }))
            }
            pilotName="Regular"
            gunnery={4}
            piloting={5}
            heatSinks={20}
          />
        </SheetHosts.Provider>
      </div>
    </section>
  );
}

export const armorList = (): HTMLElement =>
  screen.getByRole('button', { name: 'Armor List' });
