/**
 * Engine section note: the conventional-fighter engine restriction
 * (thrustCalculations.ts LEGAL_ENGINES_BY_SUBTYPE) is shown only to the
 * sub-type it applies to.
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/aerospace-unit-system/spec.md
 */

import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

import {
  createNewAerospaceStore,
  AerospaceStoreContext,
} from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';

import { EngineSection } from '../AerospaceStructureTab.EngineSection';

const CF_NOTE = 'Conventional fighters: ICE or Fuel Cell only';

function renderSection(options: {
  isConventional?: boolean;
  isSmallCraft?: boolean;
  isFixedWingSupport?: boolean;
}) {
  const store = createNewAerospaceStore({
    name: 'Test Craft',
    tonnage: options.isSmallCraft ? 100 : 50,
    techBase: TechBase.INNER_SPHERE,
    ...options,
  });
  render(
    <AerospaceStoreContext.Provider value={store}>
      <EngineSection readOnly={false} />
    </AerospaceStoreContext.Provider>,
  );
}

afterEach(cleanup);

describe('EngineSection conventional-fighter engine note', () => {
  it('shows the note for a conventional fighter', () => {
    renderSection({ isConventional: true });
    expect(screen.getByText(CF_NOTE)).toBeInTheDocument();
  });

  it('omits the note for an aerospace fighter', () => {
    renderSection({});
    expect(screen.queryByText(CF_NOTE)).toBeNull();
  });

  it('omits the note for a small craft', () => {
    renderSection({ isSmallCraft: true });
    expect(screen.queryByText(CF_NOTE)).toBeNull();
  });

  // Fixed-wing support designs carry the conventional-fighter sub-type plus
  // isFixedWingSupport (useAerospaceStore setAerospaceSubType).
  it('omits the note for a fixed-wing support vehicle', () => {
    renderSection({ isConventional: true, isFixedWingSupport: true });
    expect(screen.queryByText(CF_NOTE)).toBeNull();
  });
});
