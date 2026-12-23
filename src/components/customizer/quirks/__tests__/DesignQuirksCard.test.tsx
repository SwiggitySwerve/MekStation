/** The customizer's quirk card on a loaded catalog design. */
import { render, screen } from '@testing-library/react';
import React from 'react';

import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';

import bellerophon from '../../../../../public/data/units/battlemechs/1-age-of-war/standard/Bellerophon BEL-1X.json';
import { DesignQuirksCard } from '../DesignQuirksCard';

beforeEach(() => localStorage.clear());

it('names the quirks of a loaded design and of its weapons', () => {
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(bellerophon),
    false,
  );
  render(
    <UnitStoreContext.Provider value={createUnitStore(state)}>
      <DesignQuirksCard />
    </UnitStoreContext.Provider>,
  );

  expect(screen.getByText('Prototype')).toBeInTheDocument();
  expect(screen.getAllByText('Large Laser — Right Arm')).toHaveLength(2);
});
