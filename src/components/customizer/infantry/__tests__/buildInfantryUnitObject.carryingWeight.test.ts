/**
 * Infantry carrying weight through the editor store, record sheet, save and BLK
 * export. The pinned references are on the engine's `carryingWeight.test.ts`.
 */

import { buildInfantryUnitObject } from '@/components/customizer/infantry/buildInfantryUnitObject';
import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { extractInfantryData } from '@/services/printing/recordsheet/dataExtractors.infantry';
import {
  bindInfantry,
  formatInfantrySheetTransportWeight,
  TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
} from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { INFANTRY_TEMPLATE_IDS } from '@/services/printing/svgRecordSheetRenderer/templateElementIds';
import {
  DEFAULT_CUSTOM_UNIT_METADATA,
  projectCustomUnitMetadata,
} from '@/services/units/customUnitMetadata';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { type IUnitContract } from '@/types/contracts';
import { getEraForYear } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  calculateInfantryTransportWeight,
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { loadCatalogInfantry } from '@/utils/construction/infantry/__tests__/carryingWeight.test-helpers';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer.smallUnits';

function openCatalogState(id: string): {
  contract: IUnitContract;
  state: InfantryState;
} {
  const contract = loadCatalogInfantry(id);
  const mapped = mapInfantryDefinition(contract);
  const store = createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
  return { contract, state: store.getState() };
}

describe('computeInfantryCarryingWeightFromState — pinned TestInfantry parity', () => {
  it('computes beast mounts (1-per-creature, multi-per-creature, custom) and updates live on edit', () => {
    const base = createDefaultInfantryState();
    const branth: InfantryState = {
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Branth',
      platoonComposition: { squads: 1, troopersPerSquad: 7 },
      squadSize: 7,
      numberOfSquads: 1,
    };
    const branthRes = computeInfantryCarryingWeightFromState(branth);
    expect(branthRes.available).toBe(true);
    if (branthRes.available) {
      expect(branthRes.weightExact).toBeCloseTo((0.72 + 0.2) * 7, 6);
      expect(branthRes.weightDesign).toBe(6.5);
    }

    const hipposaur: InfantryState = {
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Hipposaur',
      platoonComposition: { squads: 4, troopersPerSquad: 2 },
      squadSize: 2,
      numberOfSquads: 4,
    };
    const hippoRes = computeInfantryCarryingWeightFromState(hipposaur);
    expect(hippoRes.available).toBe(true);
    if (hippoRes.available) {
      expect(hippoRes.weightExact).toBeCloseTo((35.5 + 0.2 * 2) * 4, 6);
      expect(hippoRes.weightDesign).toBe(144);
    }

    // Live store switch away from Hipposaur library unit drops stale beast mount.
    const opened = openCatalogState(
      'beast-infantry-hipposaur-auto-rifle-auto-cannon',
    );
    const store = createInfantryStore(opened.state);
    expect(calculateInfantryTransportWeight(store.getState())).toBe(144);
    store.getState().setInfantryMotive(InfantryMotive.JUMP);
    // PLATOON_DEFAULTS[JUMP]: 5 squads × 5 troopers = 25 × 0.165 = 4.125 -> 4.5 t
    expect(calculateInfantryTransportWeight(store.getState())).toBe(4.5);
  });
});

describe('20-design representative probe — contract, editor, sheet, save/reopen, BLK export/reparse parity', () => {
  // Exact 20 representative designs from probe-personnel-reopen-neon.json plus
  // Anti-Mek Gear and Mixed-Tech Clan field-gun controls.
  const PROBE_CASES: ReadonlyArray<{
    readonly tag: string;
    readonly unitId: string;
    readonly expectedDesign: number;
    readonly expectedSheetText: string;
  }> = [
    {
      tag: 'FOOT-standard',
      unitId: 'clan-heavy-foot-infantry-ebon-keshik-point',
      expectedDesign: 0.5,
      expectedSheetText: '0.5 tons',
    },
    {
      tag: 'JUMP-standard',
      unitId: 'jump-support-infantry-starcorps-jump-assault-infantry',
      expectedDesign: 3.5,
      expectedSheetText: '3.5 tons',
    },
    {
      tag: 'MOTORIZED-fieldgun',
      unitId: 'field-gun-infantry-motorized-batteries',
      expectedDesign: 42,
      expectedSheetText: '42.0 tons',
    },
    {
      tag: 'MECH-WHEELED',
      unitId: 'clan-anti-infantry-clan-jade-falcon-police',
      expectedDesign: 20,
      expectedSheetText: '20.0 tons',
    },
    {
      tag: 'MECH-TRACKED',
      unitId:
        'bridge-builder-engineers-take-the-time-iii-chi;-forty-eighth-division',
      expectedDesign: 13.5,
      expectedSheetText: '13.5 tons',
    },
    {
      tag: 'MECH-HOVER',
      unitId: 'surveillance-specialist-com-guards-battlefield-data-miners',
      expectedDesign: 11,
      expectedSheetText: '11.0 tons',
    },
    {
      tag: 'VTOL-Microcopter',
      unitId: 'vtol-infantry-hachiman-taro-enterprise-extraction-force',
      expectedDesign: 30.5,
      expectedSheetText: '30.5 tons',
    },
    {
      tag: 'SCUBA-Motorized',
      unitId: 'frogmen-blue-water-marine-response-teams-frogmen',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'SUBMARINE',
      unitId: 'submersible-mechanized-infantry-kraken-unleashed-the-mermen',
      expectedDesign: 18,
      expectedSheetText: '18.0 tons',
    },
    {
      tag: 'BEAST-Branth',
      unitId: 'beast-infantry-aerial',
      expectedDesign: 6.5,
      expectedSheetText: '6.5 tons',
    },
    {
      tag: 'BEAST-Hipposaur',
      unitId: 'beast-infantry-hipposaur-auto-rifle-auto-cannon',
      expectedDesign: 144,
      expectedSheetText: '144.0 tons',
    },
    {
      tag: 'BEAST-Elephant',
      unitId: 'beast-infantry-elephant-auto-rifle-mg',
      expectedDesign: 32,
      expectedSheetText: '32.0 tons',
    },
    {
      tag: 'SPEC-engineers',
      unitId:
        'firefighter-twenty-fourth-hellfire-firefighting-battalion;-84th-avalon-li;-17th-avalon-hussars',
      expectedDesign: 4.5,
      expectedSheetText: '4.5 tons',
    },
    {
      tag: 'SPEC-paramedics',
      unitId: 'foot-squad-medic',
      expectedDesign: 1,
      expectedSheetText: '1.0 tons',
    },
    {
      tag: 'SPEC-paratroops',
      unitId: 'specops-paratrooper-mi6-extraction-team',
      expectedDesign: 3,
      expectedSheetText: '3.0 tons',
    },
    {
      tag: 'AUGMENTED-prosthetics',
      unitId: 'assault-commando-ebon-magistrate-shock-troops',
      expectedDesign: 1,
      expectedSheetText: '1.0 tons',
    },
    {
      tag: 'EXACT-VS-ROUNDED-DIFF',
      unitId: 'clan-space-marine-clan-snow-raven-space-marines',
      expectedDesign: 2,
      expectedSheetText: '2.0 tons',
    },
    {
      tag: 'MOTORIZED-bare',
      unitId: 'motorized-infantry-dark-caste-bandits',
      expectedDesign: 5,
      expectedSheetText: '5.0 tons',
    },
    {
      tag: 'MOTORIZED-XCT',
      unitId: 'motorized-xct-infantry-explorer-corps-hostile-environment',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'SPACE-MARINE',
      unitId: 'space-marine-com-guards-warship-fleet-marine',
      expectedDesign: 2.5,
      expectedSheetText: '2.5 tons',
    },
    {
      tag: 'ANTIMEK-GEAR',
      unitId: 'anti-mech-jump-infantry-third-ueda-infantry',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'MIXED-CLAN-FIELDGUN',
      unitId: 'clan-field-gun-point-tracked-ac10-advanced',
      expectedDesign: 33,
      expectedSheetText: '33.0 tons',
    },
  ];

  const exporter = getBlkExportService();
  const parser = new BlkParserService();
  const handler = createInfantryHandler();

  it.each(PROBE_CASES)(
    '$tag ($unitId): contract, editor, sheet, saved, and exported/reparsed BLK all match $expectedSheetText',
    ({ unitId, expectedDesign, expectedSheetText }) => {
      const { contract, state } = openCatalogState(unitId);

      // 1. Canonical contract carrying weight
      const fromContract = computeInfantryCarryingWeightFromContract(contract);
      expect(fromContract.available).toBe(true);
      if (!fromContract.available) return;
      expect(fromContract.weightDesign).toBe(expectedDesign);

      // 2. Editor state carrying weight + legacy calculateInfantryTransportWeight facade
      const fromState = computeInfantryStateCarryingWeight(state);
      expect(fromState.available).toBe(true);
      if (!fromState.available) return;
      expect(fromState.weightDesign).toBe(expectedDesign);
      expect(fromState.weightExact).toBeCloseTo(fromContract.weightExact, 6);
      expect(calculateInfantryTransportWeight(state)).toBe(expectedDesign);

      // 3. Record sheet builder -> extractor -> bindings
      const sheetInput = buildInfantryUnitObject({ ...state, source: state });
      expect(sheetInput.tonnage).toBe(expectedDesign);
      const sheetData = extractInfantryData(sheetInput);
      const bound = bindInfantry(sheetData);
      expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
        expectedSheetText,
      );

      // 4. Save format & legitimate 0t library metadata preserved, BV preserved
      const saved = serializeCustomSmallUnitState(state, {
        id: `custom-${unitId}`,
        chassis: state.chassis,
        variant: state.model || 'Custom',
        era: getEraForYear(state.year),
      });
      const meta = projectCustomUnitMetadata(
        saved,
        DEFAULT_CUSTOM_UNIT_METADATA,
      );
      expect(meta.success).toBe(true);
      if (meta.success) {
        expect(meta.data.tonnage).toBe(0);
      }
      expect(calculateUnitBV(saved)).toBe(state.bvBreakdown?.final);

      // Saved contract carrying weight matches too.
      const fromSaved = computeInfantryCarryingWeightFromContract(saved);
      expect(fromSaved.available).toBe(true);
      if (fromSaved.available) {
        expect(fromSaved.weightDesign).toBe(expectedDesign);
      }

      // 5. BLK export -> reparse -> TestInfantry source weight + handler calculateWeight
      const exported = exporter.export(state);
      expect(exported.success).toBe(true);
      if (!exported.success || !exported.content) return;
      const parsed = parser.parse(exported.content);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      const reparsed = computeInfantrySourceConstruction(parsed.data.document);
      expect(reparsed.available).toBe(true);
      if (reparsed.available) {
        expect(reparsed.weightExact).toBeCloseTo(fromContract.weightExact, 6);
        expect(reparsed.weightDesign).toBe(expectedDesign);
      }
      const handled = handler.parse(parsed.data.document);
      expect(handled.success).toBe(true);
      if (handled.success) {
        expect(handler.calculateWeight(handled.data.unit)).toBe(expectedDesign);
      }
    },
  );
});

describe('formatInfantrySheetTransportWeight & partial buildInfantryUnitObject', () => {
  it('formats finite positive weights to "%.1f tons" and non-finite/non-positive to unavailable', () => {
    expect(formatInfantrySheetTransportWeight(3)).toBe('3.0 tons');
    expect(formatInfantrySheetTransportWeight(6.5)).toBe('6.5 tons');
    expect(formatInfantrySheetTransportWeight(144)).toBe('144.0 tons');
    expect(formatInfantrySheetTransportWeight(Number.NaN)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
    expect(formatInfantrySheetTransportWeight(0)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
    expect(formatInfantrySheetTransportWeight(-2)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
  });

  it('leaves transport tonnage unavailable when buildInfantryUnitObject receives partial input without source', () => {
    const s = createDefaultInfantryState();
    const unitObject = buildInfantryUnitObject({
      id: s.id,
      name: s.name,
      chassis: s.chassis,
      model: s.model,
      techBase: s.techBase,
      rulesLevel: s.rulesLevel,
      year: s.year,
      platoonComposition: s.platoonComposition,
      infantryMotive: s.infantryMotive,
      armorKit: s.armorKit,
      primaryWeapon: s.primaryWeapon,
      primaryWeaponId: s.primaryWeaponId,
      secondaryWeapon: s.secondaryWeapon,
      secondaryWeaponId: s.secondaryWeaponId,
      secondaryWeaponCount: s.secondaryWeaponCount,
      fieldGuns: s.fieldGuns,
      specialization: s.specialization,
      hasAntiMechTraining: s.hasAntiMechTraining,
    });
    expect(Number.isNaN(unitObject.tonnage)).toBe(true);
    const bound = bindInfantry(extractInfantryData(unitObject));
    expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
  });
});

describe('direct pinned mm-data@50f7efef BLK parity', () => {
  const parser = new BlkParserService();
  const handler = createInfantryHandler();

  const blk = (pairs: ReadonlyArray<readonly [string, string]>) =>
    pairs.map(([k, v]) => `<${k}>\n${v}\n</${k}>`).join('\n');

  // Verbatim tag sets (fluff prose omitted) from mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985
  const PINNED_BLKS: ReadonlyArray<{
    readonly unitId: string;
    readonly content: string;
    readonly expectedExact: number;
    readonly expectedDesign: number;
    readonly expectedSheet: string;
  }> = [
    {
      unitId: 'beast-infantry-hipposaur-auto-rifle-auto-cannon',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Beast Infantry (Hipposaur)'],
        ['Model', '(Auto-Rifle/Auto-Cannon)'],
        ['year', '2750'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Beast:Hipposaur'],
        ['Troopers Equipment', 'Environment Suit, Hostile'],
        ['squad_size', '2'],
        ['squadn', '4'],
        ['secondn', '2'],
        ['Primary', 'InfantryAssaultRifle'],
        ['Secondary', 'Autocannon (Semi-Portable)'],
        ['specialization', '4096'],
      ]),
      expectedExact: 143.6,
      expectedDesign: 144,
      expectedSheet: '144.0 tons',
    },
    {
      unitId: 'beast-infantry-aerial',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Beast Infantry'],
        ['Model', '(Aerial)'],
        ['year', '2300'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Beast:Branth'],
        ['Troopers Equipment', 'Free Worlds League Infantry Kit'],
        ['squad_size', '7'],
        ['squadn', '1'],
        ['Primary', 'Elephant Gun'],
      ]),
      expectedExact: 6.44,
      expectedDesign: 6.5,
      expectedSheet: '6.5 tons',
    },
    {
      unitId: 'field-gun-infantry-motorized-batteries',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Field Gun Infantry'],
        ['Model', '(Motorized Batteries)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Motorized'],
        ['Troopers Equipment', 'Taurian Concordat/Calderon Infantry Kit'],
        [
          'Field Guns Equipment',
          Array(6).fill('Light Auto Cannon/5\nIS Ammo LAC/5').join('\n'),
        ],
        ['squad_size', '10'],
        ['squadn', '3'],
        ['secondn', '2'],
        ['Primary', 'InfantryAssaultRifle'],
        ['Secondary', 'Particle Cannon (Support)'],
      ]),
      expectedExact: 41.85,
      expectedDesign: 42,
      expectedSheet: '42.0 tons',
    },
    {
      unitId: 'vtol-infantry-hachiman-taro-enterprise-extraction-force',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'VTOL Infantry'],
        ['Model', 'Hachiman Taro Enterprise Extraction Force'],
        ['year', '3045'],
        ['type', 'IS Level 4'],
        ['motion_type', 'Microcopter'],
        ['Troopers Equipment', 'Myomer, Vest'],
        ['squad_size', '4'],
        ['squadn', '4'],
        ['Primary', 'InfantryAssaultRifle'],
      ]),
      expectedExact: 30.4,
      expectedDesign: 30.5,
      expectedSheet: '30.5 tons',
    },
    {
      unitId: 'foot-squad-medic',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Foot Squad'],
        ['Model', '(Medic)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Leg'],
        ['Troopers Equipment', 'Generic Infantry Kit'],
        ['squad_size', '7'],
        ['squadn', '1'],
        ['Primary', 'Rifle (Federated Long)'],
        ['specialization', '256'],
      ]),
      expectedExact: 0.945,
      expectedDesign: 1,
      expectedSheet: '1.0 tons',
    },
    {
      unitId: 'frogmen-blue-water-marine-response-teams-frogmen',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Frogmen'],
        ['Model', 'Blue Water Marine Response Teams (Frogmen)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Motorized SCUBA'],
        ['Troopers Equipment', 'Flak, Standard'],
        ['squad_size', '6'],
        ['squadn', '2'],
        ['secondn', '1'],
        ['Primary', 'InfantryFederatedBarrettM61A'],
        ['Secondary', 'Support Laser'],
        ['specialization', '4096'],
      ]),
      expectedExact: 3.54,
      expectedDesign: 4,
      expectedSheet: '4.0 tons',
    },
  ];

  it.each(PINNED_BLKS)(
    '$unitId matches pinned BLK source, handler, contract, editor state, and sheet ($expectedSheet)',
    ({ unitId, content, expectedExact, expectedDesign, expectedSheet }) => {
      const parsed = parser.parse(content);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const blkWeight = computeInfantrySourceConstruction(parsed.data.document);
      expect(blkWeight.available).toBe(true);
      if (!blkWeight.available) return;
      expect(blkWeight.weightExact).toBeCloseTo(expectedExact, 6);
      expect(blkWeight.weightDesign).toBe(expectedDesign);

      const handled = handler.parse(parsed.data.document);
      expect(handled.success).toBe(true);
      if (!handled.success) return;
      expect(handler.calculateWeight(handled.data.unit)).toBe(expectedDesign);

      const { contract, state } = openCatalogState(unitId);
      const contractWeight =
        computeInfantryCarryingWeightFromContract(contract);
      expect(contractWeight.available).toBe(true);
      if (contractWeight.available) {
        expect(contractWeight.weightExact).toBeCloseTo(
          blkWeight.weightExact,
          6,
        );
        expect(contractWeight.weightDesign).toBe(blkWeight.weightDesign);
      }

      const stateWeight = computeInfantryCarryingWeightFromState(state);
      expect(stateWeight.available).toBe(true);
      if (stateWeight.available) {
        expect(stateWeight.weightExact).toBeCloseTo(blkWeight.weightExact, 6);
        expect(stateWeight.weightDesign).toBe(blkWeight.weightDesign);
      }
      expect(calculateInfantryTransportWeight(state)).toBe(expectedDesign);

      const bound = bindInfantry(
        extractInfantryData(
          buildInfantryUnitObject({ ...state, source: state }),
        ),
      );
      expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
        expectedSheet,
      );
    },
  );
});
