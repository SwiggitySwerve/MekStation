import { act, render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import { AerospaceStatusBar } from '../AerospaceStatusBar';

function loadCatalogState(fileName: string) {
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

function loadCatalogStore(fileName: string) {
  return createAerospaceStore(loadCatalogState(fileName));
}

function createUnratedSupportStore() {
  return createAerospaceStore({
    ...loadCatalogState('King Karnov Transport KC-6.json'),
    structuralTechRating: undefined,
    engineTechRating: undefined,
    armorTechRating: undefined,
  });
}

describe('AerospaceStatusBar live native mass', () => {
  it.each([false, true])(
    'displays exact 0.0 t free on Ahab AHB-443 (never legacy 33.5 t) and updates immediately on edits, compact=%s',
    (compact) => {
      const store = loadCatalogStore('Ahab AHB-443.json');
      const view = render(
        <AerospaceStoreContext.Provider value={store}>
          <AerospaceStatusBar compact={compact} />
        </AerospaceStoreContext.Provider>,
      );

      expect(view.container.textContent).not.toContain('33.5 t');
      expect(view.container.textContent).toContain('0.0 t');
      if (!compact) {
        expect(view.container.textContent).toContain('90.0 t used');
      }

      // Add 1t Medium Laser -> -1.0 t free (overweight)
      act(() => {
        store.getState().addEquipment(
          {
            id: 'medium-laser',
            name: 'Medium Laser',
            category: EquipmentCategory.ENERGY_WEAPON,
            techBase: TechBase.INNER_SPHERE,
            rulesLevel: RulesLevel.STANDARD,
            weight: 1,
            criticalSlots: 1,
            costCBills: 40000,
            battleValue: 46,
            heat: 3,
            introductionYear: 2470,
          },
          AerospaceLocation.NOSE,
        );
      });
      expect(view.container.textContent).toContain('-1.0 t');
      if (!compact) {
        expect(view.container.textContent).toContain('91.0 t used');
      }

      // Switch to XL engine (-7.0 t) -> +6.0 t free
      act(() => {
        store.getState().setAerospaceEngineType(AerospaceEngineType.XL);
      });
      expect(view.container.textContent).toContain('6.0 t');
      if (!compact) {
        expect(view.container.textContent).toContain('84.0 t used');
      }
    },
  );

  it.each([false, true])(
    'displays incomplete state instead of a fabricated total for FWS missing ratings and SmallCraft missing quarters, compact=%s',
    (compact) => {
      const fwsStore = createUnratedSupportStore();
      const fwsView = render(
        <AerospaceStoreContext.Provider value={fwsStore}>
          <AerospaceStatusBar compact={compact} />
        </AerospaceStoreContext.Provider>,
      );
      expect(fwsView.container.textContent).toContain(
        compact ? 'Mass incomplete' : 'Incomplete',
      );
      fwsView.unmount();

      const scStore = createAerospaceStore({
        ...loadCatalogState("'Astrolux' Staryacht LC-100.json"),
        transporters: undefined,
      });
      const scView = render(
        <AerospaceStoreContext.Provider value={scStore}>
          <AerospaceStatusBar compact={compact} />
        </AerospaceStoreContext.Provider>,
      );
      expect(scView.container.textContent).toContain(
        compact ? 'Mass incomplete' : 'Incomplete',
      );
    },
  );

  it.each([false, true])(
    'displays exact 0.0 t free on fully loaded Astrolux Staryacht and reacts immediately to crew/heat-sink edits, compact=%s',
    (compact) => {
      const store = loadCatalogStore("'Astrolux' Staryacht LC-100.json");
      const view = render(
        <AerospaceStoreContext.Provider value={store}>
          <AerospaceStatusBar compact={compact} />
        </AerospaceStoreContext.Provider>,
      );

      if (compact) {
        expect(view.container.textContent).toContain('0.0 t free');
      } else {
        expect(view.container.textContent).toContain('Weight Free0.0 t');
        expect(view.container.textContent).toContain('200.0 t used');
      }

      // Real edit: adding heat sinks increases mass immediately while quarters stay intact
      act(() => {
        store.getState().setHeatSinks(3);
      });
      if (compact) {
        expect(view.container.textContent).toContain('-2.0 t free');
      } else {
        expect(view.container.textContent).toContain('Weight Free-2.0 t');
        expect(view.container.textContent).toContain('202.0 t used');
      }

      // Real edit: changing crew strips source quarters lines and flips to Incomplete
      act(() => {
        store.getState().setCrew({
          crew: 5,
          passengers: 2,
          marines: 0,
          quartersTons: 31,
        });
      });
      expect(view.container.textContent).toContain(
        compact ? 'Mass incomplete' : 'Incomplete',
      );
    },
  );

  it('reacts to FWS armorTechRating and Omni baseChassisFireConWeight edits and passes ConvFighter vstol', () => {
    const kcStore = createUnratedSupportStore();
    const kcView = render(
      <AerospaceStoreContext.Provider value={kcStore}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(kcView.container.textContent).toContain('Incomplete');

    act(() => {
      kcStore.getState().setSupportRating('structuralTechRating', 3);
      kcStore.getState().setSupportRating('engineTechRating', 3);
    });
    // Still missing armorTechRating for 133 pts of BAR-7 armor
    expect(kcView.container.textContent).toContain('Incomplete');

    act(() => {
      kcStore.getState().setSupportRating('armorTechRating', 3);
    });
    expect(kcView.container.textContent).toContain('Weight Free0.0 t');
    expect(kcView.container.textContent).toContain('200.0 t used');
    kcView.unmount();

    // Omni FWS reacts to setBaseChassisFireConWeight
    const omniFwsStore = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Omni Scout FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
    );
    act(() => {
      omniFwsStore.getState().setIsOmni(true);
      omniFwsStore.getState().setSupportRating('barRating', 6);
      omniFwsStore.getState().setSupportRating('structuralTechRating', 3);
      omniFwsStore.getState().setSupportRating('engineTechRating', 3);
      omniFwsStore
        .getState()
        .setAerospaceEngineType(AerospaceEngineType.FUSION);
      omniFwsStore.getState().setSafeThrust(4);
      omniFwsStore.getState().setFuelPoints(100);
      omniFwsStore.getState().addEquipment(
        {
          id: 'advanced-fire-control',
          name: 'Advanced Fire Control',
          category: EquipmentCategory.ELECTRONICS,
          techBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.STANDARD,
          weight: 0,
          criticalSlots: 1,
          costCBills: 0,
          battleValue: 0,
          heat: 0,
          introductionYear: 2500,
        },
        AerospaceLocation.FUSELAGE,
      );
    });
    const omniView = render(
      <AerospaceStoreContext.Provider value={omniFwsStore}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(omniView.container.textContent).toContain('Incomplete');
    expect(omniView.container.textContent).toContain('Needs base FC');

    act(() => {
      omniFwsStore.getState().setBaseChassisFireConWeight(1);
    });
    // 17.0 t base + 1.0 t baseChassisFireConWeight = 18.0 t used, 32.0 t free
    expect(omniView.container.textContent).toContain('Weight Free32.0 t');
    expect(omniView.container.textContent).toContain('18.0 t used');

    act(() => {
      omniFwsStore.getState().setBaseChassisFireConWeight(2.5);
    });
    expect(omniView.container.textContent).toContain('Weight Free30.5 t');
    expect(omniView.container.textContent).toContain('19.5 t used');
    omniView.unmount();

    // ConvFighter with live vstol=true includes ceilHalf(0.05 * 50) = 2.5 t VSTOL mass
    const vstolStore = createAerospaceStore({
      ...loadCatalogState('Bluehawk Combat Support Fighter MSF-42.json'),
      vstol: true,
    });
    const vstolView = render(
      <AerospaceStoreContext.Provider value={vstolStore}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(vstolView.container.textContent).toContain('-2.5 t');
    expect(vstolView.container.textContent).toContain('52.5 t used');
  });

  it('displays live computed mass for an FWS once required typed ratings are set', () => {
    const store = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Custom FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
    );
    const view = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );

    // Before ratings are chosen, unfinished FWS is shown as Incomplete
    expect(view.container.textContent).toContain('Incomplete');

    act(() => {
      store.getState().setSupportRating('barRating', 6);
      store.getState().setSupportRating('structuralTechRating', 3);
      store.getState().setSupportRating('engineTechRating', 3);
      store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
      store.getState().setSafeThrust(4);
      store.getState().setFuelPoints(100);
    });

    // 50t - 17t used = 33.0 t free
    expect(view.container.textContent).toContain('33.0 t');
    expect(view.container.textContent).toContain('17.0 t used');
  });

  it.each([false, true])(
    'displays Unavailable for unresolved equipment without inventing 1t per item, compact=%s',
    (compact) => {
      const store = createAerospaceStore(
        createDefaultAerospaceState({
          name: 'Unknown Gear Fighter',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
      );
      act(() => {
        store.getState().addEquipment(
          {
            id: 'nonexistent-plasma-cannon-999',
            name: 'Unknown Gun',
            category: EquipmentCategory.ENERGY_WEAPON,
            techBase: TechBase.INNER_SPHERE,
            rulesLevel: RulesLevel.STANDARD,
            weight: 99,
            criticalSlots: 1,
            costCBills: 1000,
            battleValue: 1,
            heat: 1,
            introductionYear: 3050,
          },
          AerospaceLocation.NOSE,
        );
      });
      const view = render(
        <AerospaceStoreContext.Provider value={store}>
          <AerospaceStatusBar compact={compact} />
        </AerospaceStoreContext.Provider>,
      );
      expect(view.container.textContent).toContain(
        compact ? 'Mass unavailable' : 'Unavailable',
      );
    },
  );
});
