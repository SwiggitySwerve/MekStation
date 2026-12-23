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

import { render, screen } from '@testing-library/react';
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
  compact?: boolean;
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
      <AerospaceStatusBar compact={options.compact} />
    </AerospaceStoreContext.Provider>,
  );
  return { view };
}

function weightFreeElements() {
  const root = screen.getByText('Weight Free').parentElement as HTMLElement;
  return {
    root,
    valueEl: root.children[1] as HTMLElement,
    subEl: root.children[2] as HTMLElement,
  };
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
    const over5 = weightFreeElements();
    expect(over5.valueEl.textContent).toBe('-5 kg');
    expect(over5.valueEl).toHaveClass('text-red-400');
    expect(over5.subEl.textContent).toBe('5,004 kg used');
    expect(document.body.textContent).not.toMatch(/\d+\.\d{3}/);
    expect(document.body.textContent).not.toContain('-0.0');
    over5Kg.view.unmount();

    const over1Kg = renderStatus({
      tonnage: 4.999,
      used: 5,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightFreeElements().valueEl.textContent).toBe('-1 kg');
    expect(weightFreeElements().valueEl).toHaveClass('text-red-400');
    expect(weightFreeElements().subEl.textContent).toBe('5,000 kg used');
    over1Kg.view.unmount();

    // Sub-kg exact 4.9994 (+400 g) -> ceilSupportWeight = 5,000 kg -> -1 kg error.
    const subKgOver = renderStatus({
      tonnage: 4.999,
      used: 4.9994,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightFreeElements().valueEl.textContent).toBe('-1 kg');
    expect(weightFreeElements().valueEl).toHaveClass('text-red-400');
    expect(weightFreeElements().subEl.textContent).toBe('5,000 kg used');
    subKgOver.view.unmount();

    const exact = renderStatus({
      tonnage: 4.999,
      used: 4.999,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightFreeElements().valueEl.textContent).toBe('0 kg');
    expect(weightFreeElements().valueEl).toHaveClass('text-green-400');
    expect(weightFreeElements().subEl.textContent).toBe('4,999 kg used');
    exact.view.unmount();

    const under4Kg = renderStatus({
      tonnage: 4.999,
      used: 4.995,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightFreeElements().valueEl.textContent).toBe('4 kg');
    expect(weightFreeElements().valueEl).toHaveClass('text-text-theme-primary');
    expect(weightFreeElements().subEl.textContent).toBe('4,995 kg used');
  });

  it('displays whole-kg free capacity on <5t FWS and keeps >=5t FWS on 0.01 t precision', () => {
    const { view } = renderStatus({
      tonnage: 4.999,
      used: 4.99,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    expect(weightFreeElements().valueEl.textContent).toBe('9 kg');
    expect(weightFreeElements().subEl.textContent).toBe('4,990 kg used');
    expect(weightFreeElements().valueEl).toHaveClass('text-text-theme-primary');
    view.unmount();

    renderStatus({
      tonnage: 50,
      used: 50.005,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const { valueEl, subEl } = weightFreeElements();
    expect(valueEl.textContent).toBe('-0.01 t');
    expect(subEl.textContent).toBe('50.01 t used');
    expect(valueEl).toHaveClass('text-red-400');
  });

  it.each([false, true])(
    'treats 0.25 t aerospace excess as allowed warning and 0.26 t as error, compact=%s',
    (compact) => {
      const allowed = renderStatus({
        tonnage: 50,
        used: 50.25,
        unitType: 'AeroSpaceFighter',
        compact,
      });
      if (compact) {
        const el = screen.getByText('-0.25 t free');
        expect(el).toHaveClass('text-warning');
        expect(el).not.toHaveClass('text-red-400');
        expect(el.getAttribute('title')).toContain('50.25 t');
      } else {
        const { root, valueEl, subEl } = weightFreeElements();
        expect(valueEl.textContent).toBe('-0.25 t');
        expect(subEl.textContent).toBe('50.25 t used');
        expect(valueEl).toHaveClass('text-warning');
        expect(valueEl).not.toHaveClass('text-red-400');
        expect(root.getAttribute('title')).toContain('50.25 t');
      }
      allowed.view.unmount();

      renderStatus({
        tonnage: 50,
        used: 50.26,
        unitType: 'AeroSpaceFighter',
        compact,
      });
      if (compact) {
        expect(screen.getByText('-0.26 t free')).toHaveClass('text-red-400');
      } else {
        const { valueEl } = weightFreeElements();
        expect(valueEl.textContent).toBe('-0.26 t');
        expect(valueEl).toHaveClass('text-red-400');
      }
    },
  );

  it('preserves explicit Unavailable state for non-finite mass without fabricating zero', () => {
    renderStatus({
      tonnage: 50,
      used: Number.NaN,
      unitType: 'AeroSpaceFighter',
    });
    const { valueEl } = weightFreeElements();
    expect(valueEl.textContent).toBe('Unavailable');
    expect(valueEl).toHaveClass('text-warning');
    expect(valueEl.textContent).not.toContain('— t');
  });

  it('displays whole-kg Mass and Weight Free readouts for sub-5t Fixed-Wing Support and keeps 5 t on 0.01 t', () => {
    const full = renderStatus({
      tonnage: 4.999,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const massRoot = screen.getByText('Mass').parentElement as HTMLElement;
    expect(massRoot.children[1].textContent).toBe('4,999 kg');
    expect(massRoot.children[2].textContent).toBe('Small Support Vehicle');
    expect(screen.queryByText('Tonnage')).not.toBeInTheDocument();

    const { root, valueEl, subEl } = weightFreeElements();
    expect(valueEl.textContent).toBe('-5 kg');
    expect(valueEl).toHaveClass('text-red-400');
    expect(subEl.textContent).toBe('5,004 kg used');
    expect(root.getAttribute('title')).toContain('4,999 kg');
    expect(root.getAttribute('title')).toContain('5,004 kg');
    expect(root.getAttribute('title')).not.toContain('of 5.0 t');
    full.view.unmount();

    const compact = renderStatus({
      tonnage: 4.999,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
      compact: true,
    });
    expect(
      screen.getByText('4,999 kg · Small Support Vehicle'),
    ).toBeInTheDocument();
    const compactWeight = screen.getByText('-5 kg free');
    expect(compactWeight).toBeInTheDocument();
    expect(compactWeight).toHaveClass('text-red-400');
    compact.view.unmount();

    renderStatus({
      tonnage: 5,
      used: 5.004,
      unitType: 'FixedWingSupport',
      isFixedWingSupport: true,
    });
    const tonRoot = screen.getByText('Tonnage').parentElement as HTMLElement;
    expect(tonRoot.children[1].textContent).toBe('5.0 t');
    expect(tonRoot.children[2].textContent).toBe('Medium Support Vehicle');
    expect(weightFreeElements().valueEl.textContent).toBe('0.0 t');
    expect(weightFreeElements().valueEl).toHaveClass('text-green-400');
  });
});
