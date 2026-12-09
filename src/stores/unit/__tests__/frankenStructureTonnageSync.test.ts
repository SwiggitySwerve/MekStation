/**
 * FrankenMek donor tonnage follows chassis tonnage edits as Java does. Pinned MegaMek 48fcb2f64,
 * Mek.java:712-723 (syncMatchingFrankenMekStructureTonnageToChassis): every location whose donor
 * tonnage equals the old centre-torso tonnage moves to the new chassis tonnage; then the centre-torso
 * clamp (Mek.java:742-775). Donors that do not match keep their tonnage. A configuration change drops
 * the map: Java has no in-place configuration change (each configuration is its own Mek subclass).
 *
 * Expected structure terms (structure + gyro) come from a headless probe at the pin: MTF from mm-data
 * 50f7efef, setWeight(80), then syncMatchingFrankenMekStructureTonnageToChassis(old CT), then the BV
 * report (MekBVCalculator processStructure). Probe and output:
 * _scratch/sm-audit-reports/parity-split1a/owner-r4/java-probe/ (FrankenTonnageProbe.java, probe-output.txt).
 *
 * Real catalog units, loader, store, structure-weight owner and BV calculator.
 *
 * @spec openspec/specs/battle-value-system/spec.md
 * @spec openspec/specs/internal-structure-system/spec.md
 */
import fs from 'node:fs';
import path from 'node:path';

import { initializeEquipment } from '@/__tests__/service/printing/catalogRecordSheets.helpers';
import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import {
  calculateStructureWeight,
  syncFrankenStructureToChassis,
} from '@/utils/construction/structureCalculations';

const DIR = 'public/data/units/battlemechs';
const ANASTASIA = "6-dark-age/standard/Hunchback HBK-LGN-Pin 'Anastasia'.json";
const SNEEDE =
  '3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json';

type Store = ReturnType<typeof openUnit>;
type State = ReturnType<Store['getState']>;

function openUnit(file: string) {
  const raw: unknown = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), DIR, file), 'utf8'),
  );
  return createUnitStore(
    unitLoaderService.mapToUnitState(
      parseUnit(raw as Parameters<typeof parseUnit>[0]),
      true,
    ),
  );
}

/** mechBVTerms' structure term: structure plus gyro. */
function structureTerm(state: State): number {
  const mech = projectEditableMech(
    buildEditableMechProjectionInput(state),
    calculateWalkMP(state.engineRating, state.tonnage),
  );
  const { breakdown } = calculateUnitBV(
    buildEditableMechBVInput(mech),
    mech.id,
  );
  if (!breakdown) throw new Error('no BV breakdown');
  return breakdown.structureBV + breakdown.gyroBV;
}

function structureWeight(state: State): number {
  return calculateStructureWeight(state.tonnage, state.internalStructureType, {
    configuration: state.configuration,
    frankenStructure: state.frankenStructure,
  });
}

/** The same unit with no donor tonnage: every location at the chassis tonnage. */
function withoutDonorTonnage(state: State): State {
  if (!state.frankenStructure) return state;
  const { locationTonnage: _dropped, ...rest } = state.frankenStructure;
  return { ...state, frankenStructure: rest };
}

beforeAll(initializeEquipment);

describe('setTonnage', () => {
  it("moves Anastasia's matching donors to the new chassis tonnage", () => {
    const store = openUnit(ANASTASIA);
    store.getState().setTonnage(80);
    const state = store.getState();

    expect(
      Object.values(state.frankenStructure?.locationTonnage ?? {}),
    ).toEqual(Array(8).fill(80));
    const plain = withoutDonorTonnage(state);
    expect(structureTerm(state)).toBe(structureTerm(plain));
    // Pinned probe: totalInternal 122 x 1.5 + 80 t x gyro 0.5.
    expect(structureTerm(state)).toBe(223);
    expect(structureWeight(state)).toBe(structureWeight(plain));
  });

  it("keeps Sneede's non-matching donors (LA 70, LT 65) as Java does", () => {
    const store = openUnit(SNEEDE);
    store.getState().setTonnage(80);
    const state = store.getState();

    expect(state.frankenStructure?.locationTonnage).toEqual({
      LEFT_ARM: 70,
      RIGHT_ARM: 80,
      LEFT_TORSO: 65,
      RIGHT_TORSO: 80,
      CENTER_TORSO: 80,
      HEAD: 80,
      LEFT_LEG: 80,
      RIGHT_LEG: 80,
    });
    // Pinned probe: totalInternal 118 x 1.5 + 80 t x gyro 0.5 = 217; all-80 donors give 223.
    expect(structureTerm(state)).toBe(217);
    expect(structureTerm(withoutDonorTonnage(state))).toBe(223);
    // 6 x 80 t shares + LA 7 x 0.1 + LT 6.5 x 0.15 = 7.675, ceiled to the half ton (TestMek.java:118-139).
    expect(structureWeight(state)).toBe(8);
  });

  it('leaves an ordinary unit without a donor map', () => {
    const store = openUnit('2-star-league/standard/Atlas AS7-D.json');
    store.getState().setTonnage(95);
    expect(store.getState().frankenStructure).toBeUndefined();
  });
});

describe('setConfiguration', () => {
  it('drops the donor map when the configuration changes', () => {
    const store = openUnit(SNEEDE);
    store.getState().setConfiguration(MechConfiguration.QUAD);
    const state = store.getState();

    expect(state.frankenStructure).toBeUndefined();
    expect(structureWeight(state)).toBe(
      calculateStructureWeight(state.tonnage, state.internalStructureType, {
        configuration: MechConfiguration.QUAD,
      }),
    );
  });

  it('keeps the donor map when the configuration is unchanged', () => {
    const store = openUnit(SNEEDE);
    const before = store.getState().frankenStructure;
    store.getState().setConfiguration(store.getState().configuration);
    expect(store.getState().frankenStructure).toBe(before);
  });
});

describe('syncFrankenStructureToChassis clamps (Mek.java:742-775)', () => {
  const structure = (locationTonnage: Record<string, number>) => ({
    type: 'STANDARD',
    locationTonnage,
  });

  it('caps other locations at 100 when the centre torso is 100 or less', () => {
    expect(
      syncFrankenStructureToChassis(
        structure({ CENTER_TORSO: 120, LEFT_ARM: 150, RIGHT_ARM: 90 }),
        120,
        60,
      ).locationTonnage,
    ).toEqual({ CENTER_TORSO: 60, LEFT_ARM: 100, RIGHT_ARM: 90 });
  });

  it('caps other locations at 200 when the centre torso is over 100', () => {
    expect(
      syncFrankenStructureToChassis(
        structure({ CENTER_TORSO: 60, LEFT_ARM: 150 }),
        60,
        120,
      ).locationTonnage,
    ).toEqual({ CENTER_TORSO: 120, LEFT_ARM: 150 });
  });

  it('raises legs to the centre torso', () => {
    expect(
      syncFrankenStructureToChassis(
        structure({ CENTER_TORSO: 50, LEFT_LEG: 40, RIGHT_LEG: 70 }),
        50,
        75,
      ).locationTonnage,
    ).toEqual({ CENTER_TORSO: 75, LEFT_LEG: 75, RIGHT_LEG: 75 });
  });

  it('treats quad arm slots as legs', () => {
    expect(
      syncFrankenStructureToChassis(
        structure({ CENTER_TORSO: 50, FRONT_LEFT_LEG: 40, LEFT_ARM: 40 }),
        50,
        60,
        MechConfiguration.QUAD,
      ).locationTonnage,
    ).toEqual({ CENTER_TORSO: 60, FRONT_LEFT_LEG: 60, LEFT_ARM: 60 });
  });

  it('treats the tripod centre leg as a leg and biped arms as arms', () => {
    expect(
      syncFrankenStructureToChassis(
        structure({ CENTER_TORSO: 50, CENTER_LEG: 40, LEFT_ARM: 40 }),
        50,
        60,
        MechConfiguration.TRIPOD,
      ).locationTonnage,
    ).toEqual({ CENTER_TORSO: 60, CENTER_LEG: 60, LEFT_ARM: 40 });
  });
});
