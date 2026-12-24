/**
 * Precision and family overweight-allowance boundary tests for AerospaceStatusBar.
 *
 * Local display/decision boundary: user-specified 0.01 t precision via
 * `formatTons` (`packages/engine/src/utils/physical/tonnage.ts`) and `assessUnitWeight`
 * (`packages/engine/src/utils/validation/unitWeight.ts`).
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestXMLOption.java:54-55`, `EntityVerifier.java:88`, `TestEntity.java:151-156,1083`:
 *   non-FWS aerospace (`TestAero`, `TestSmallCraft`) allows up to 0.25 t overweight.
 * - `FixedWingSupport.java:57,131-133`, `TestEntity.java:147-148`,
 *   `UnitVerifierOptions.xml:135-137`: Fixed-Wing Support verifies under
 *   `TestSupportVehicle` with 0 t overweight tolerance.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { AerospaceEditorMassResult } from '@/utils/construction/aerospace/editorMass';

import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';
import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import * as editorMass from '@/utils/construction/aerospace/editorMass';

import { AerospaceStatusBar } from '../AerospaceStatusBar';

jest.mock('@/utils/construction/aerospace/editorMass', () => {
  const actual = jest.requireActual<typeof editorMass>(
    '@/utils/construction/aerospace/editorMass',
  );
  return {
    ...actual,
    computeAerospaceEditorMass: jest.fn(actual.computeAerospaceEditorMass),
  };
});

const mockComputeAerospaceEditorMass = jest.mocked(
  editorMass.computeAerospaceEditorMass,
);

function makeAvailableMass(
  unitType: 'AeroSpaceFighter' | 'FixedWingSupport' | 'SmallCraft',
  tonnage: number,
  used: number,
): AerospaceEditorMassResult {
  const verifier =
    unitType === 'FixedWingSupport'
      ? 'TestSupportVehicle'
      : unitType === 'SmallCraft'
        ? 'TestSmallCraft'
        : 'TestAero';
  return {
    available: true,
    status: 'available',
    verifier,
    terms: {},
    exact: used,
    used,
    remaining: tonnage - used,
    document: {
      blockVersion: 1,
      version: 'MAM0',
      unitType,
      mappedUnitType: BLK_UNIT_TYPE_MAP[unitType],
      name: 'Precision Test',
      model: 'PT-1',
      year: 3050,
      type: 'IS Level 2',
      motionType: 'Aerodyne',
      tonnage,
      safeThrust: 4,
      heatsinks: 10,
      sinkType: 0,
      fuel: 80,
      engineType: 0,
      armorType: 0,
      cockpitType: 0,
      armor: [0, 0, 0, 0],
      equipmentByLocation: {},
      rawTags: {},
    },
  };
}

function renderStatus(options: {
  tonnage: number;
  used: number;
  unitType: 'AeroSpaceFighter' | 'FixedWingSupport' | 'SmallCraft';
  isFixedWingSupport?: boolean;
}) {
  mockComputeAerospaceEditorMass.mockReturnValue(
    makeAvailableMass(options.unitType, options.tonnage, options.used),
  );
  const store = createAerospaceStore(
    createDefaultAerospaceState({
      name: 'Precision Craft',
      tonnage: options.tonnage,
      techBase: TechBase.INNER_SPHERE,
      isConventional: options.isFixedWingSupport === true,
      isFixedWingSupport: options.isFixedWingSupport === true,
    }),
  );
  const view = render(
    <AerospaceStoreContext.Provider value={store}>
      <AerospaceStatusBar />
    </AerospaceStoreContext.Provider>,
  );
  return { view };
}

function weightElements() {
  const root = screen.getByText('Weight').parentElement as HTMLElement;
  return {
    root,
    valueEl: root.children[1] as HTMLElement,
    subEl: root.children[2] as HTMLElement,
  };
}

/** Opens the checks panel, where the amount over the limit is worded. */
function checksPanelText() {
  fireEvent.click(
    screen.getByRole('button', { name: /Review aerospace checks/ }),
  );
  return screen.getByRole('dialog').textContent;
}

afterEach(() => {
  mockComputeAerospaceEditorMass.mockReset();
});

describe('AerospaceStatusBar precision and overweight boundaries', () => {
  it('measures sub-5t Fixed-Wing Support in whole kilograms, rejecting +1 kg / +5 kg / sub-kg ceil excess as error', () => {
    const over5Kg = renderStatus({
      tonnage: 4.999,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const over5 = weightElements();
    expect(over5.valueEl.textContent).toBe('5,004');
    expect(over5.valueEl).toHaveClass('text-red-400');
    expect(over5.subEl.textContent).toBe('/ 4,999 kg');
    // Read the strip and the panel apart: joined, "×1.50" runs into "3 errors".
    const stats = screen.getByRole('group', { name: 'Unit statistics' });
    const panel = checksPanelText();
    expect(panel).toContain('Overweight by 5 kg');
    for (const text of [stats.textContent, panel]) {
      expect(text).not.toMatch(/\d+\.\d{3}/);
      expect(text).not.toContain('-0.0');
    }
    over5Kg.view.unmount();

    const over1Kg = renderStatus({
      tonnage: 4.999,
      used: 5,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightElements().valueEl.textContent).toBe('5,000');
    expect(weightElements().valueEl).toHaveClass('text-red-400');
    expect(weightElements().subEl.textContent).toBe('/ 4,999 kg');
    expect(checksPanelText()).toContain('Overweight by 1 kg');
    over1Kg.view.unmount();

    // Sub-kg exact 4.9994 (+400 g) -> ceilSupportWeight = 5,000 kg -> 1 kg error.
    const subKgOver = renderStatus({
      tonnage: 4.999,
      used: 4.9994,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightElements().valueEl.textContent).toBe('5,000');
    expect(weightElements().valueEl).toHaveClass('text-red-400');
    expect(weightElements().subEl.textContent).toBe('/ 4,999 kg');
    expect(checksPanelText()).toContain('Overweight by 1 kg');
    subKgOver.view.unmount();

    const exact = renderStatus({
      tonnage: 4.999,
      used: 4.999,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightElements().valueEl.textContent).toBe('4,999');
    expect(weightElements().valueEl).toHaveClass('text-text-theme-primary');
    expect(weightElements().subEl.textContent).toBe('/ 4,999 kg');
    exact.view.unmount();

    const under4Kg = renderStatus({
      tonnage: 4.999,
      used: 4.995,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightElements().valueEl.textContent).toBe('4,995');
    expect(weightElements().valueEl).toHaveClass('text-text-theme-primary');
    expect(weightElements().subEl.textContent).toBe('/ 4,999 kg');
  });

  it('displays whole-kg used weight on <5t FWS and keeps >=5t FWS on 0.01 t precision', () => {
    const { view } = renderStatus({
      tonnage: 4.999,
      used: 4.99,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightElements().valueEl.textContent).toBe('4,990');
    expect(weightElements().subEl.textContent).toBe('/ 4,999 kg');
    expect(weightElements().valueEl).toHaveClass('text-text-theme-primary');
    view.unmount();

    renderStatus({
      tonnage: 50,
      used: 50.005,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const { valueEl, subEl } = weightElements();
    expect(valueEl.textContent).toBe('50.01');
    expect(subEl.textContent).toBe('/ 50.0 t');
    expect(valueEl).toHaveClass('text-red-400');
    expect(checksPanelText()).toContain('Overweight by 0.01 t');
  });

  it('treats 0.25 t aerospace excess as allowed warning and 0.26 t as error', () => {
    const allowed = renderStatus({
      tonnage: 50,
      used: 50.25,
      unitType: 'AeroSpaceFighter',
    });
    const { root, valueEl, subEl } = weightElements();
    expect(valueEl.textContent).toBe('50.25');
    expect(subEl.textContent).toBe('/ 50.0 t');
    expect(valueEl).toHaveClass('text-warning');
    expect(valueEl).not.toHaveClass('text-red-400');
    expect(root.getAttribute('title')).toContain('50.25 t');
    expect(checksPanelText()).not.toContain('Overweight by');
    allowed.view.unmount();

    renderStatus({
      tonnage: 50,
      used: 50.26,
      unitType: 'AeroSpaceFighter',
    });
    expect(weightElements().valueEl.textContent).toBe('50.26');
    expect(weightElements().valueEl).toHaveClass('text-red-400');
    expect(checksPanelText()).toContain('Overweight by 0.01 t');
  });

  it('preserves explicit Unavailable state for non-finite mass without fabricating zero', () => {
    renderStatus({
      tonnage: 50,
      used: Number.NaN,
      unitType: 'AeroSpaceFighter',
    });
    const { valueEl } = weightElements();
    expect(valueEl.textContent).toBe('Unavailable');
    expect(valueEl).toHaveClass('text-warning');
    expect(valueEl.textContent).not.toContain('— t');
  });

  it('displays whole-kg Weight readouts for sub-5t Fixed-Wing Support and keeps 5 t on 0.01 t', () => {
    const small = renderStatus({
      tonnage: 4.999,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(screen.queryByText('Tonnage')).not.toBeInTheDocument();

    const { root, valueEl, subEl } = weightElements();
    expect(valueEl.textContent).toBe('5,004');
    expect(valueEl).toHaveClass('text-red-400');
    expect(subEl.textContent).toBe('/ 4,999 kg');
    expect(root.getAttribute('title')).toMatch(/^Small Support Vehicle\. /);
    expect(root.getAttribute('title')).toContain('4,999 kg');
    expect(root.getAttribute('title')).toContain('5,004 kg');
    expect(root.getAttribute('title')).not.toContain('of 5.0 t');
    small.view.unmount();

    renderStatus({
      tonnage: 5,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const tons = weightElements();
    expect(tons.subEl.textContent).toBe('/ 5.0 t');
    expect(tons.root.getAttribute('title')).toMatch(
      /^Medium Support Vehicle\. /,
    );
    expect(tons.valueEl.textContent).toBe('5.0');
    expect(tons.valueEl).toHaveClass('text-text-theme-primary');
  });
});
