/**
 * Targeted FWS, fighter-fallback, small-craft, and unavailable-status tests
 * for AerospaceStatusBar.
 *
 * Pinned authorities (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestEntity.java:1127-1168,1186-1212` (`getRawArmorPoints`, `getArmorPoints`, `getMaximumArmorPoints`)
 *   - `TestSupportVehicle.java:585-639` (`maxArmorFactor`, `armorWeightPerPoint`)
 *   - `TestAero.java:187-197` (`maxArmorPoints`)
 *   - `FixedWingSupport.java:57,74-81,131-133`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ArmorAllocationView.java:243-294`
 *   - `UnitUtil.java:779-793`
 */

import { act, cleanup, render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import {
  createDefaultAerospaceState,
  createEmptyAerospaceArmorAllocation,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';

import { AerospaceStatusBar } from '../AerospaceStatusBar';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function loadCatalogState(fileName: string): AerospaceState {
  const parsed = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace', fileName),
        'utf8',
      ),
    ),
  );
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace unit for ${fileName}`);
  }
  return mapAerospaceDefinitionToState(parsed);
}

function makeFwsState(
  tonnage: number,
  overrides: Partial<AerospaceState> = {},
): AerospaceState {
  return {
    ...createDefaultAerospaceState({
      id: `fws-status-${tonnage}`,
      name: 'Test FWS',
      tonnage,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    }),
    structuralTechRating: 3,
    engineTechRating: 3,
    ...overrides,
  };
}

function allocationOf(total: number) {
  return {
    ...createEmptyAerospaceArmorAllocation(),
    [AerospaceLocation.NOSE]: total,
  };
}

function renderStatus(state: AerospaceState, compact = false) {
  const store = createAerospaceStore(state);
  const view = render(
    <AerospaceStoreContext.Provider value={store}>
      <AerospaceStatusBar compact={compact} />
    </AerospaceStoreContext.Provider>,
  );
  return { store, view };
}

function armorElements() {
  const root = screen.getByText('Armor').parentElement as HTMLElement;
  return {
    root,
    valueEl: root.children[1] as HTMLElement,
    subEl: root.children[2] as HTMLElement,
  };
}

describe('AerospaceStatusBar — Fixed-Wing Support armor figures', () => {
  it.each([
    {
      name: 'Zugvogel Prime (200 t BAR 10 @ E, 11.5 t, 204 pts)',
      tonnage: 200,
      barRating: 10,
      armorTechRating: 4,
      armorTonnage: 11.5,
      allocated: 204,
      maxPoints: 204,
    },
    {
      name: 'Caravan Heavy Transport (200 t BAR 6 @ D, 7.0 t, 184 pts)',
      tonnage: 200,
      barRating: 6,
      armorTechRating: 3,
      armorTonnage: 7.0,
      allocated: 184,
      maxPoints: 204,
    },
    {
      name: 'Jetta Coruna 4X (35 t BAR 2 @ D, 1.0 t, 39 pts)',
      tonnage: 35,
      barRating: 2,
      armorTechRating: 3,
      armorTonnage: 1.0,
      allocated: 39,
      maxPoints: 39,
    },
    {
      name: 'Stork Light Refueling (80 t BAR 10 @ D, 5.5 t, 84 pts capped)',
      tonnage: 80,
      barRating: 10,
      armorTechRating: 3,
      armorTonnage: 5.5,
      allocated: 84,
      maxPoints: 84,
    },
    {
      name: 'Tsuru VIP Aircraft (100 t BAR 10 @ D, 6.5 t, 103 pts)',
      tonnage: 100,
      barRating: 10,
      armorTechRating: 3,
      armorTonnage: 6.5,
      allocated: 103,
      maxPoints: 104,
    },
    {
      name: 'Boomerang Spotter Plane (4.999 t BAR 2 @ D, 0.104 t, 8 pts)',
      tonnage: 4.999,
      barRating: 2,
      armorTechRating: 3,
      armorTonnage: 0.104,
      allocated: 8,
      maxPoints: 8,
    },
  ])(
    'reports exact allocated green status for canonical BAR FWS: $name',
    ({
      tonnage,
      barRating,
      armorTechRating,
      armorTonnage,
      allocated,
      maxPoints,
    }) => {
      renderStatus(
        makeFwsState(tonnage, {
          usesBarArmor: true,
          barRating,
          armorTechRating,
          armorTonnage,
          armorAllocation: allocationOf(allocated),
        }),
      );

      const { root, valueEl, subEl } = armorElements();
      expect(valueEl.textContent).toBe(String(allocated));
      expect(subEl.textContent).toBe('allocated');
      expect(valueEl).toHaveClass('text-green-400');
      expect(valueEl).not.toHaveClass('text-red-400');
      expect(root.getAttribute('title')).toContain(`${maxPoints} max`);
    },
  );

  it('uses barMaterialRating instead of protection barRating for split BAR FWS', () => {
    // 50 t FWS, BAR 10 material @ Tech F (0.052 t/pt), BAR 5 protection, 1.0 t -> 19 pts
    renderStatus(
      makeFwsState(50, {
        usesBarArmor: true,
        barMaterialRating: 10,
        barRating: 5,
        armorTechRating: 5,
        armorTonnage: 1.0,
        armorAllocation: allocationOf(19),
      }),
    );

    const { valueEl, subEl } = armorElements();
    expect(valueEl.textContent).toBe('19');
    expect(subEl.textContent).toBe('allocated');
    expect(valueEl).toHaveClass('text-green-400');
  });

  it('uses kilogram-rounded non-BAR FWS density (0.063 t/pt for Standard) without requiring armorTechRating', () => {
    // 50 t Standard non-BAR FWS at 3.0 t -> floor(3.0 / 0.063) = 47 pts (not 48)
    const { view } = renderStatus(
      makeFwsState(50, {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 10,
        armorTechRating: undefined,
        armorTonnage: 3.0,
        armorAllocation: allocationOf(47),
      }),
    );
    expect(armorElements().subEl.textContent).toBe('allocated');
    expect(armorElements().valueEl).toHaveClass('text-green-400');
    view.unmount();

    // 48 pts at 3.0 t is 1 point over-allocated -> error
    renderStatus(
      makeFwsState(50, {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 10,
        armorTechRating: undefined,
        armorTonnage: 3.0,
        armorAllocation: allocationOf(48),
      }),
    );
    expect(armorElements().subEl.textContent).toBe('-1');
    expect(armorElements().valueEl).toHaveClass('text-red-400');
  });

  it.each([false, true])(
    'warns when the armor rating is removed from a fixed-wing support design, compact=%s',
    (compact) => {
      const state = loadCatalogState('King Karnov Transport KC-6.json');
      const { store, view } = renderStatus(
        { ...state, armorTechRating: undefined },
        compact,
      );

      expect(view.container.textContent).not.toContain('NaN');
      if (compact) {
        const armorEl = screen.getByText('133 armor');
        expect(armorEl).toHaveClass('text-warning');
        expect(armorEl).not.toHaveClass('text-red-400');
        expect(armorEl.getAttribute('title')).toBeTruthy();
      } else {
        const { root, valueEl, subEl } = armorElements();
        expect(valueEl.textContent).toBe('133');
        expect(subEl.textContent).toBe('—');
        expect(valueEl).toHaveClass('text-warning');
        expect(valueEl).not.toHaveClass('text-green-400');
        expect(valueEl).not.toHaveClass('text-red-400');
        expect(root.getAttribute('title')).toContain('204 max');
      }

      // Setting Armor Tech Rating D (3) and exact BLK 6.0 t armor unlocks green 0 unallocated
      act(() => {
        store.getState().setSupportRating('armorTechRating', 3);
        store.getState().setArmorTonnage(6.0);
      });
      if (!compact) {
        const { valueEl, subEl } = armorElements();
        expect(valueEl.textContent).toBe('133');
        expect(subEl.textContent).toBe('allocated');
        expect(valueEl).toHaveClass('text-green-400');
      }
    },
  );

  it('shows honest warning for patchwork FWS within cap and error when exceeding legal cap', () => {
    const patchworkWithinCap = makeFwsState(50, {
      usesBarArmor: false,
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: {
        Nose: 0,
        'Left Wing': 0,
        'Right Wing': 0,
        Aft: 0,
      },
      armorTonnage: 3.0,
      armorAllocation: allocationOf(40),
    });
    const { view } = renderStatus(patchworkWithinCap);
    expect(view.container.textContent).not.toContain('NaN');
    const within = armorElements();
    expect(within.valueEl.textContent).toBe('40');
    expect(within.subEl.textContent).toBe('—');
    expect(within.valueEl).toHaveClass('text-warning');
    expect(within.valueEl).not.toHaveClass('text-green-400');
    expect(within.root.getAttribute('title')).toContain('54 max');
    view.unmount();

    // 60 pts exceeds 50 t FWS max of 54 even though uniform budget is unavailable
    const patchworkOverCap = {
      ...patchworkWithinCap,
      armorAllocation: allocationOf(60),
    };
    renderStatus(patchworkOverCap);
    const over = armorElements();
    expect(over.valueEl.textContent).toBe('60');
    expect(over.subEl.textContent).toBe('over max');
    expect(over.valueEl).toHaveClass('text-red-400');
    expect(over.root.getAttribute('title')).toContain('54 max');
  });

  it('shows honest unavailable warning for unsupported BAR + ATR pair and contradictory non-BAR + barMaterialRating', () => {
    // BAR 10 @ B (armorTechRating: 1) is unsupported in BAR_WEIGHT_PER_POINT
    const { view } = renderStatus(
      makeFwsState(80, {
        usesBarArmor: true,
        barRating: 10,
        armorTechRating: 1,
        armorTonnage: 5.0,
        armorAllocation: allocationOf(40),
      }),
    );
    expect(view.container.textContent).not.toContain('NaN');
    expect(view.container.textContent).not.toContain('Infinity');
    expect(armorElements().valueEl.textContent).toBe('40');
    expect(armorElements().subEl.textContent).toBe('—');
    expect(armorElements().valueEl).toHaveClass('text-warning');
    view.unmount();

    // Contradictory usesBarArmor: false with barMaterialRating set
    renderStatus(
      makeFwsState(50, {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barMaterialRating: 6,
        armorTonnage: 2.0,
        armorAllocation: allocationOf(30),
      }),
    );
    expect(armorElements().valueEl.textContent).toBe('30');
    expect(armorElements().subEl.textContent).toBe('—');
    expect(armorElements().valueEl).toHaveClass('text-warning');
  });
});

describe('AerospaceStatusBar — fighterArmor alignment and Small Craft preservation', () => {
  it('caps non-FWS Conventional Fighter available points via fighterArmor (50 t at 3.5 t -> 50 max, not 56)', () => {
    const cfState = {
      ...createDefaultAerospaceState({
        id: 'cf-50t-status',
        name: 'Conv Fighter 50t',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
      }),
      armorTonnage: 3.5,
      armorAllocation: allocationOf(50),
    };
    renderStatus(cfState);

    const { root, valueEl, subEl } = armorElements();
    expect(valueEl.textContent).toBe('50');
    expect(subEl.textContent).toBe('allocated');
    expect(valueEl).toHaveClass('text-green-400');
    expect(root.getAttribute('title')).toContain('50 max');
  });

  it('caps ASF Clan Ferro-Fibrous available points via fighterArmor (50 t at 21.0 t -> 400 max, not 403)', () => {
    const asfState = {
      ...createDefaultAerospaceState({
        id: 'asf-50t-clan-ff-status',
        name: 'Clan ASF 50t',
        tonnage: 50,
        techBase: TechBase.CLAN,
      }),
      armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
      armorTonnage: 21,
      armorAllocation: allocationOf(400),
    };
    renderStatus(asfState);

    const { valueEl, subEl } = armorElements();
    expect(valueEl.textContent).toBe('400');
    expect(subEl.textContent).toBe('allocated');
    expect(valueEl).toHaveClass('text-green-400');
  });

  it('uses fighterArmor multiplier for Primitive fighter armor (10.72 pts/t, not 16 pts/t fallback)', () => {
    // 50 t Primitive ASF at 5.0 t -> floor(5 * 10.72) = 53 pts
    const primitiveAsf = {
      ...createDefaultAerospaceState({
        id: 'asf-50t-primitive-status',
        name: 'Primitive ASF 50t',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      armorType: ArmorTypeEnum.PRIMITIVE,
      armorTonnage: 5,
      armorAllocation: allocationOf(53),
    };
    renderStatus(primitiveAsf);

    const { valueEl, subEl } = armorElements();
    expect(valueEl.textContent).toBe('53');
    expect(subEl.textContent).toBe('allocated');
    expect(valueEl).toHaveClass('text-green-400');
  });

  it('preserves Small Craft armor totals and updates on arc allocation edits', () => {
    const scState = loadCatalogState("'Astrolux' Staryacht LC-100.json");
    const { store } = renderStatus(scState);

    const initialAllocated =
      scState.armorAllocation[AerospaceLocation.NOSE] +
      scState.armorAllocation[AerospaceLocation.LEFT_WING] +
      scState.armorAllocation[AerospaceLocation.RIGHT_WING] +
      scState.armorAllocation[AerospaceLocation.AFT];
    expect(armorElements().valueEl.textContent).toBe(String(initialAllocated));
    expect(armorElements().subEl.textContent).toBe('allocated');
    expect(armorElements().valueEl).toHaveClass('text-green-400');

    act(() => {
      store
        .getState()
        .setArcArmor(
          AerospaceLocation.NOSE,
          scState.armorAllocation[AerospaceLocation.NOSE] - 5,
        );
    });
    expect(armorElements().valueEl.textContent).toBe(
      String(initialAllocated - 5),
    );
    expect(armorElements().subEl.textContent).toBe('+5');
    expect(armorElements().valueEl).toHaveClass('text-warning');
  });

  it('reports honest unavailable status for Patchwork non-FWS fighters and preserves zero-armor FWS', () => {
    const patchworkFighter = {
      ...createDefaultAerospaceState({
        id: 'asf-patchwork-status',
        name: 'Patchwork Fighter',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: {
        Nose: 19,
        'Left Wing': 0,
        'Right Wing': 0,
        Aft: 0,
      },
      armorTonnage: 5,
      armorAllocation: allocationOf(80),
    };
    const first = renderStatus(patchworkFighter);
    expect(armorElements().valueEl.textContent).toBe('80');
    expect(armorElements().subEl.textContent).toBe('—');
    expect(armorElements().valueEl).toHaveClass('text-warning');
    expect(armorElements().root.getAttribute('title')).toContain('400 max');
    first.view.unmount();

    // Canonical zero-armor Boomerang (4.999 t BAR 2 @ D, 0 t, 0 pts) -> green allocated
    renderStatus(
      makeFwsState(4.999, {
        usesBarArmor: true,
        barRating: 2,
        armorTechRating: 3,
        armorTonnage: 0,
        armorAllocation: createEmptyAerospaceArmorAllocation(),
      }),
    );
    expect(armorElements().valueEl.textContent).toBe('0');
    expect(armorElements().subEl.textContent).toBe('allocated');
    expect(armorElements().valueEl).toHaveClass('text-green-400');
    expect(armorElements().root.getAttribute('title')).toContain('8 max');
  });
});
