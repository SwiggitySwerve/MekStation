import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  clearAllStores,
  hydrateOrCreateUnit,
} from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era } from '@/types/temporal/Era';
import {
  createLibrarySaveReceipt,
  getEditableUnitSnapshot,
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/unit-editor/unitEditSnapshot';
import {
  normalizeUnitSaveEquipmentIds,
  stringifyUnitSaveFingerprint,
} from '@/unit-editor/unitSaveFingerprints';
import { LIBRARY_WRITER_VERSION } from '@/unit-editor/unitSaveState';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';
import {
  SOURCE_ONLY_FACTS,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import type { IRawSerializedUnit } from '../types';

import crab from '../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/King Crab KGC-0000.json';
import rifleman from '../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/Rifleman RFL-3N (Legend Killer 2).json';
import celerity from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Celerity CLR-03-O.json';
import scarecrow from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Scarecrow UCU-F4.json';
import uni from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Uni ATAE-70 ArtilleryMech.json';
import { mapTechBase, mapTechBaseMode } from '../componentMappers';
import { getCriticalSlotsForLocation } from '../criticalSlotEquipment';
import { mapEquipment, mapEquipmentWithDiagnostics } from '../equipmentMapping';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';
import {
  byPosition,
  cells,
  legacyCriticalSlots,
  lostCells,
  sourceOnly,
} from './criticalSlotSave.test-support';
import scarecrowSourceCells from './fixtures/scarecrow-source-cells.library-fingerprint.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  clearAllStores();
  localStorage.clear();
});

const loader = new UnitLoaderService();

function expectedCells(
  text: string,
  location: MechLocation,
  ...slots: number[]
): IUnrecoveredCriticalSlot[] {
  return slots.map((slot) => ({ text, location, slot }));
}
const L = MechLocation;
const SCARECROW_LOSS = [
  ...expectedCells('IS Endo-Composite', L.LEFT_ARM, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_ARM, 11),
  ...expectedCells('IS Endo-Composite', L.RIGHT_ARM, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_ARM, 11),
  ...expectedCells('Jump Jet', L.LEFT_TORSO, 6),
  ...expectedCells('IS Endo-Composite', L.LEFT_TORSO, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_TORSO, 11),
  ...expectedCells('Jump Jet', L.RIGHT_TORSO, 6),
  ...expectedCells('IS Endo-Composite', L.RIGHT_TORSO, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_TORSO, 11),
  ...expectedCells('Jump Jet', L.CENTER_TORSO, 8),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_LEG, 5),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_LEG, 5),
];
const CELERITY_LOSS = [
  ...expectedCells('IS Endo Steel', L.FRONT_LEFT_LEG, 4, 5),
  ...expectedCells('IS Endo Steel', L.FRONT_RIGHT_LEG, 4, 5),
  ...expectedCells('ISMASC', L.LEFT_TORSO, 9),
  ...expectedCells('IS Endo Steel', L.LEFT_TORSO, 10, 11),
  ...expectedCells('ISDroneOperatingSystem', L.RIGHT_TORSO, 6),
  ...expectedCells('IS Endo Steel', L.RIGHT_TORSO, 7, 8, 9, 10),
  ...expectedCells('IS Endo Steel', L.REAR_LEFT_LEG, 4, 5),
  ...expectedCells('IS Endo Steel', L.REAR_RIGHT_LEG, 4, 5),
];
const UNI_LOSS = [
  ...expectedCells('ISThumper', L.LEFT_TORSO, 0, 1, 2, 3, 4, 5, 6),
  ...expectedCells('Cargo:SIZE:1.0', L.LEFT_TORSO, 7, 8, 9),
  ...expectedCells('ISThumper', L.RIGHT_TORSO, 0, 1, 2, 3, 4, 5, 6),
  ...expectedCells('Cargo:SIZE:1.0', L.RIGHT_TORSO, 8, 9, 10),
  ...expectedCells('ISThumper', L.CENTER_TORSO, 10),
];

const finalMissing = (state: UnitState) =>
  byPosition([...cells(state.unrecoveredCriticalSlots), ...sourceOnly(state)]);
const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'saved-probe',
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });

// Compare positions independently of the loader's preservation decision.
it.each([
  { source: scarecrow, expected: SCARECROW_LOSS, count: 16, kept: true },
  { source: celerity, expected: CELERITY_LOSS, count: 16, kept: true },
  { source: uni, expected: UNI_LOSS, count: 21, kept: true },
  { source: crab, expected: [], count: 0, kept: false },
] as const)(
  '$source.chassis $source.model exposes exactly the cells really lost on save/reopen',
  ({ source, expected, count, kept }) => {
    const state = loader.mapToUnitState(parseUnit(source), true);
    const saved = save(state);
    const reopened = loader.mapToUnitState(parseUnit(saved), false);
    const reopenedSource = reopened.bvContext?.source;
    if (!reopenedSource) throw new Error('Missing reopened source');
    const actualLoss = lostCells(parseUnit(source), reopenedSource);
    expect(finalMissing(state)).toEqual(byPosition(expected));
    expect(finalMissing(state)).toHaveLength(count);
    expect(state.unrecoveredCriticalSlots).toEqual(actualLoss);
    if (kept) {
      expect(actualLoss).toEqual([]);
      for (const { text, location, slot } of sourceOnly(state))
        expect(
          getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot],
        ).toBe(text);
      expect(byPosition(sourceOnly(reopened))).toEqual(
        byPosition(sourceOnly(state)),
      );
    } else {
      expect(sourceOnly(state)).toEqual([]);
      expect(actualLoss).toEqual(expected);
    }
    expect(reopened.unrecoveredCriticalSlots).toEqual([]);
    expect(saved).not.toHaveProperty('unrecoveredCriticalSlots');
  },
);

// The same cells are exactly the loss when they cannot be kept: a draft from
// before 1.2.3a carries no source-only placements.
it.each([
  { source: scarecrow, expected: SCARECROW_LOSS },
  { source: uni, expected: UNI_LOSS },
] as const)(
  '$source.chassis $source.model loses exactly its listed cells without source-only placements',
  ({ source, expected }) => {
    const legacy = legacyCriticalSlots(
      loader.mapToUnitState(parseUnit(source), true),
    );
    const reopened = loader.mapToUnitState(parseUnit(save(legacy)), false);
    const reopenedSource = reopened.bvContext?.source;
    if (!reopenedSource) throw new Error('Missing reopened source');
    const actualLoss = lostCells(parseUnit(source), reopenedSource);
    expect(byPosition(actualLoss)).toEqual(byPosition(expected));
    expect(byPosition(legacy.unrecoveredCriticalSlots ?? [])).toEqual(
      byPosition(actualLoss),
    );
    expect(reopened.unrecoveredCriticalSlots).toEqual([]);
  },
);

it('keeps source-only cells through an unrelated edit: Uni ATAE-70 ArtilleryMech', () => {
  const store = createUnitStore(loader.mapToUnitState(parseUnit(uni), false));
  const kept = sourceOnly(store.getState());
  expect(kept).toHaveLength(UNI_LOSS.length);
  store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
  expect(store.getState().isModified).toBe(true);
  const saved = save(store.getState());
  for (const { text, location, slot } of kept)
    expect(
      getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot],
    ).toBe(text);
});

it('refuses a save that would overwrite a source-only cell, leaving the draft unchanged', () => {
  const state = loader.mapToUnitState(parseUnit(uni), false);
  const [target] = sourceOnly(state).filter(
    (cell) => cell.text === 'Cargo:SIZE:1.0',
  );
  expect(target).toBeDefined();
  const mover = state.equipment.find(
    (item) => item.criticalSlots === 1 && item.location,
  );
  if (!mover) throw new Error('Expected a one-slot mount to move');
  const edited: UnitState = {
    ...state,
    isModified: true,
    equipment: state.equipment.map((item) =>
      item === mover
        ? { ...item, location: target.location, slots: [target.slot] }
        : item,
    ),
  };
  const before = JSON.stringify(edited);
  // The first conflicting cell in the moved mount's locations is named.
  expect(() => save(edited)).toThrow(
    /conflicts with read-only .+ Your draft remains open\./,
  );
  expect(JSON.stringify(edited)).toBe(before);
  // A transient conflict never breaks dirty checks.
  expect(() => getUnitLibraryFingerprint(edited)).not.toThrow();
});

it.each([scarecrow, celerity, uni, crab])(
  'keeps the array facade equipment identical for $chassis $model',
  (source) => {
    const args = [
      source.equipment,
      mapTechBase(source.techBase),
      mapTechBaseMode(source.techBase),
      source.criticalSlots,
      source.tonnage,
    ] as const;
    expect(normalizeUnitSaveEquipmentIds(mapEquipment(...args))).toEqual(
      normalizeUnitSaveEquipmentIds(
        mapEquipmentWithDiagnostics(...args).equipment,
      ),
    );
  },
);

it('automatically removes a cell once a mount occupies it, without changing a notice kind list', () => {
  const source = {
    ...uni,
    equipment: [
      ...uni.equipment,
      { id: 'cargo', location: 'LEFT_TORSO', slots: [7] },
    ],
  };
  const state = loader.mapToUnitState(parseUnit(source), true);
  expect(finalMissing(state)).toHaveLength(20);
  expect(sourceOnly(state)).toHaveLength(20);
  expect(finalMissing(state)).not.toContainEqual({
    text: 'Cargo:SIZE:1.0',
    location: 'Left Torso',
    slot: 7,
  });
});

it('retains the loader list through browser draft hydration without changing the fingerprint', () => {
  const state = loader.mapToUnitState(parseUnit(scarecrow), true);
  const before = getUnitDraftFingerprint(state);
  createUnitStore(state).setState({ isModified: false });
  const restored = hydrateOrCreateUnit(state.id, {
    name: state.name,
    tonnage: state.tonnage,
    techBase: state.techBase,
  }).getState();
  expect(restored.unrecoveredCriticalSlots).toEqual(
    state.unrecoveredCriticalSlots,
  );
  // 1.2.3a: the hydrated draft can still write its source-only cells back.
  expect(sourceOnly(state)).toHaveLength(SCARECROW_LOSS.length);
  expect(restored.bvContext?.sourceOnlySlots).toEqual(
    state.bvContext?.sourceOnlySlots,
  );
  expect(getUnitDraftFingerprint(restored)).toBe(before);
});

// Re-captured on PR-D1 head 83e1d7cf5e9ac11ce56e16ef074918615ccf9d81: PR-D1 recovers the crit-only
// Bloodhound (LT 7-9) and IS CASE II (RT 8) mounts. First captured on main
// 9736ad5c70ed27e4923f7c330cfad06dbfe3b2b1 before implementation.
const SCARECROW_DRAFT_LITERAL =
  '{"armActuators":{"Left Arm":{"hand":false,"lowerArm":false},"Right Arm":{"hand":false,"lowerArm":false}},"armorAllocation":{"Center Leg":0,"Center Torso":18,"centerTorsoRear":5,"Front Left Leg":0,"Front Right Leg":0,"Head":9,"Left Arm":11,"Left Leg":18,"Left Torso":14,"leftTorsoRear":5,"Rear Left Leg":0,"Rear Right Leg":0,"Right Arm":11,"Right Leg":18,"Right Torso":14,"rightTorsoRear":5},"armorTonnage":8,"armorType":"Standard","baseChassisHeatSinks":-1,"chassis":"Scarecrow","clanName":"","cockpitType":"Standard","componentTechBases":{"armor":"Inner Sphere","chassis":"Inner Sphere","engine":"Inner Sphere","gyro":"Inner Sphere","heatsink":"Inner Sphere","movement":"Inner Sphere","myomer":"Inner Sphere","targeting":"Inner Sphere"},"configuration":"Biped","engineRating":200,"engineType":"XL Engine (IS)","enhancement":null,"equipment":[{"category":"Misc Equipment","criticalSlots":1,"equipmentId":"b-pod","heat":0,"instanceId":"equipment-0","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Leg","name":"B-Pod","slots":[4],"techBase":"Inner Sphere","weight":1},{"category":"Misc Equipment","criticalSlots":1,"equipmentId":"b-pod","heat":0,"instanceId":"equipment-1","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Leg","name":"B-Pod","slots":[4],"techBase":"Inner Sphere","weight":1},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"clan-er-medium-laser","heat":5,"instanceId":"equipment-2","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"ER Medium Laser (Clan)","slots":[2],"techBase":"Clan","weight":1},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"medium-pulse-laser","heat":4,"instanceId":"equipment-3","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Medium Pulse Laser","slots":[3],"techBase":"Inner Sphere","weight":2},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-4","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Light Machine Gun (Clan)","slots":[4],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-5","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Light Machine Gun (Clan)","slots":[5],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-6","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Light Machine Gun (Clan)","slots":[6],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-7","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Light Machine Gun (Clan)","slots":[7],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"lmga","heat":0,"instanceId":"equipment-8","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","name":"Light Machine Gun Array","slots":[8],"techBase":"Clan","weight":0.25},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"clan-er-medium-laser","heat":5,"instanceId":"equipment-9","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"ER Medium Laser (Clan)","slots":[2],"techBase":"Clan","weight":1},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"medium-pulse-laser","heat":4,"instanceId":"equipment-10","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Medium Pulse Laser","slots":[3],"techBase":"Inner Sphere","weight":2},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-11","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Light Machine Gun (Clan)","slots":[4],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-12","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Light Machine Gun (Clan)","slots":[5],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-13","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Light Machine Gun (Clan)","slots":[6],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"clan-light-machine-gun","heat":0,"instanceId":"equipment-14","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Light Machine Gun (Clan)","slots":[7],"techBase":"Clan","weight":0.25},{"category":"Ballistic Weapon","criticalSlots":1,"equipmentId":"lmga","heat":0,"instanceId":"equipment-15","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","name":"Light Machine Gun Array","slots":[8],"techBase":"Clan","weight":0.25},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"clan-er-medium-laser","heat":5,"instanceId":"equipment-16","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Center Torso","name":"ER Medium Laser (Clan)","slots":[9],"techBase":"Clan","weight":1},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"er-flamer","heat":4,"instanceId":"equipment-17","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Center Torso","name":"ER Flamer","slots":[10],"techBase":"Inner Sphere","weight":1},{"category":"Energy Weapon","criticalSlots":1,"equipmentId":"er-flamer","heat":4,"instanceId":"equipment-18","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Head","name":"ER Flamer","slots":[3],"techBase":"Inner Sphere","weight":1},{"category":"Misc Equipment","criticalSlots":3,"equipmentId":"double-heat-sink","heat":0,"instanceId":"equipment-19","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":false,"location":"Left Torso","name":"Double Heat Sink","slots":[3,4,5],"techBase":"Inner Sphere","weight":1},{"category":"Misc Equipment","criticalSlots":3,"equipmentId":"double-heat-sink","heat":0,"instanceId":"equipment-20","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":false,"location":"Right Torso","name":"Double Heat Sink","slots":[3,4,5],"techBase":"Inner Sphere","weight":1},{"category":"Ammunition","criticalSlots":1,"equipmentId":"light-machine-gun-ammo-half","heat":0,"instanceId":"equipment-21","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Torso","name":"Light Machine Gun Ammo [Half]","slots":[7],"techBase":"Inner Sphere","weight":0.5},{"category":"Electronics","criticalSlots":3,"equipmentId":"bloodhound-active-probe","heat":0,"instanceId":"equipment-22","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Torso","name":"Bloodhound Active Probe","slots":[7,8,9],"techBase":"Inner Sphere","weight":2},{"category":"Misc Equipment","criticalSlots":1,"equipmentId":"caseii","heat":0,"instanceId":"equipment-23","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Torso","name":"CASE II","slots":[8],"techBase":"Inner Sphere","weight":1}],"fluff":{"capabilities":"<p>Built on a Corean Model 000 endo-composite chassis and powered by a GM 200 XL engine, the Scarecrow achieves a top speed of 86 kph, supplemented by three Rawlings 80 jump jets providing 90 meters of jump capability. While not fast by medium BattleMech standards, the Scarecrow is more than quick enough to run down any conventional infantry formation. A compact gyroscope frees internal volume for the design\'s extensive weapons suite and electronic warfare systems.</p><p>The Scarecrow carries an impressive anti-infantry arsenal. Three ExoStar Pinnacle Clan-specification extended-range medium lasers provide accurate fire at range, while two Omicron 950 medium pulse lasers deliver punishing close-range salvos. Eight GM Ultralight Clan light machine guns, paired in two Corean Bulletstorm machine gun arrays, shred unarmored infantry with devastating efficiency. Two Zippo Longtorch extended-range flamers flush entrenched troops from cover, and two Federated Mantrap anti-battle armor pods ensure even armored infantry cannot safely close. Eight tons of StarGuard III armor with CASE II protection provides adequate survivability, while a Chameleon Light Polarization Shield and Bloodhound Active Probe allow the Scarecrow to hunt its prey undetected.</p><p>The Scarecrow\'s extreme specialization is also its greatest weakness. The design carries no weapons effective against hardened targets, leaving it dangerously vulnerable in any engagement against other BattleMechs or combat vehicles. Its armor, sufficient to shrug off small arms fire, offers little protection against autocannon or PPC fire, and the reliance on an XL engine means that a single unlucky torso hit can end the engagement. Pilots assigned to the Scarecrow must rely entirely on stealth and mobility to avoid enemy heavy assets, and any breakdown in situational awareness can prove fatal.</p>","deployment":"<p>The base UCU-F4 Scarecrow is fielded exclusively by specialized AFFS anti-infantry formations, typically operating in pairs or lances attached to larger combined-arms task forces. These units are deployed to contested worlds where enemy infantry concentrations threaten supply lines, forward bases, or civilian populations. The Scarecrow\'s stealth systems allow it to operate ahead of friendly lines, identifying and eliminating infantry formations before they can entrench or disperse. Field commanders value the design for its ability to clear urban districts and dense terrain that would otherwise require costly infantry-on-infantry operations, though its complete dependence on friendly units for protection against armored threats limits its independent operational range.</p>","history":"<p>The Scarecrow emerged from a classified Corean Enterprises program in the late thirty-first century, entering production in 3099. Incorporating both Clan and Inner Sphere technology, including Clan-specification weapons manufactured under license by Corean and General Motors, the design pushed the boundaries of what the AFFS was willing to field. The AFFS deliberately kept the design secret, officially denying its existence for over four decades. This secrecy reflected the political sensitivity surrounding a BattleMech designed explicitly to kill infantry, a role that attracted criticism from humanitarian organizations and foreign governments alike.</p><p>The most storied, if unverified, deployment of the Scarecrow took place on McComb over a fifteen-year period. Draconis Combine Mustered Soldiery infantrymen deployed to raid the world propagated the legend of the Dragon of Gorman Heights, a spectral figure of fire and steel said to appear and annihilate entire platoons of foot soldiers. While never officially confirmed, most analysts believe repeated Scarecrow deployments designed to attack DCMS infantry on a psychological scale reinforced this legend.</p><p>When the AFFS finally acknowledged the Scarecrow in the 3140s, humanitarian agencies condemned its deployment, arguing that a BattleMech designed solely to kill infantry crossed ethical boundaries. The AFFS largely dismissed these complaints, with defenders of the program citing the long history of anti-infantry designs stretching back to machines like the Piranha and the Stinger. Reports place Scarecrows along the Periphery March border, suggesting the AFFS intends to use them to dissuade pirate attacks, though the pressures of Capellan and Combine incursions make broader deployment likely only a matter of time.</p>","manufacturer":"Corean Enterprises","overview":"<p>The Scarecrow is a rare, mixed-technology medium BattleMech introduced in 3099 by Corean Enterprises at their Augusta facility. Designed exclusively for the Armed Forces of the Federated Suns, the Scarecrow was purpose-built for a single grim mission: the eradication of enemy infantry. Combining advanced technology from multiple sources, including Clan-specification weapons manufactured under license, the design is a deliberate and controversial approach to anti-infantry warfare that has drawn both praise from military planners and condemnation from humanitarian organizations. Few Scarecrows are known to exist, and the design has never been observed outside Federated Suns service.</p>","primaryFactory":"Augusta","systemManufacturer":{"ARMOR":"StarGuard","CHASSIS":"Corean","COMMUNICATIONS":"Achernar Electronics","ENGINE":"GM","JUMP_JET":"Rawlings","TARGETING":"Federated Stalker"}},"gyroType":"Compact Gyro","heatSinkCount":10,"heatSinkType":"Double (IS)","internalStructureType":"Endo-Composite","isOmni":false,"jumpJetType":"Standard","jumpMP":3,"lamMode":"Mech","model":"UCU-F4","mulId":"6336","name":"Scarecrow UCU-F4","quadVeeMode":"Mech","role":"Brawler","rulesLevel":"Standard","selectionMemory":{"armor":{},"cockpit":{},"engine":{},"gyro":{},"heatSink":{},"structure":{}},"techBase":"Inner Sphere","techBaseMode":"mixed","tonnage":40,"unitType":"BattleMech","year":3099}';
const SCARECROW_LIBRARY_LITERAL =
  '{"armor":{"allocation":{"Center Leg":0,"Center Torso":{"front":18,"rear":5},"Front Left Leg":0,"Front Right Leg":0,"Head":9,"Left Arm":11,"Left Leg":18,"Left Torso":{"front":14,"rear":5},"Rear Left Leg":0,"Rear Right Leg":0,"Right Arm":11,"Right Leg":18,"Right Torso":{"front":14,"rear":5}},"type":"STANDARD"},"baseChassisHeatSinks":-1,"chassis":"Scarecrow","cockpit":"STANDARD","componentTechBases":{"armor":"INNER_SPHERE","chassis":"INNER_SPHERE","engine":"INNER_SPHERE","gyro":"INNER_SPHERE","heatsink":"INNER_SPHERE","movement":"INNER_SPHERE","myomer":"INNER_SPHERE","targeting":"INNER_SPHERE"},"configuration":"Biped","criticalSlots":{"Center Torso":[null,null,null,null,null,null,null,null,null,"ER Medium Laser (Clan)","ER Flamer",null],"Head":[null,null,null,"ER Flamer",null,null],"Left Arm":["Shoulder","Upper Arm","ER Medium Laser (Clan)","Medium Pulse Laser","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun Array",null,null,null],"Left Leg":[null,null,null,null,"B-Pod",null],"Left Torso":[null,null,null,"Double Heat Sink","Double Heat Sink","Double Heat Sink",null,null,null,null,null,null],"Right Arm":["Shoulder","Upper Arm","ER Medium Laser (Clan)","Medium Pulse Laser","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun (Clan)","Light Machine Gun Array",null,null,null],"Right Leg":[null,null,null,null,"B-Pod",null],"Right Torso":[null,null,null,"Double Heat Sink","Double Heat Sink","Double Heat Sink",null,"Light Machine Gun Ammo [Half]",null,null,null,null]},"engine":{"rating":200,"type":"XL"},"equipment":[{"id":"b-pod","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Leg","slots":[4]},{"id":"b-pod","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Leg","slots":[4]},{"id":"clan-er-medium-laser","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[2]},{"id":"medium-pulse-laser","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[3]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[4]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[5]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[6]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[7]},{"id":"lmga","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Left Arm","slots":[8]},{"id":"clan-er-medium-laser","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[2]},{"id":"medium-pulse-laser","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[3]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[4]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[5]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[6]},{"id":"clan-light-machine-gun","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[7]},{"id":"lmga","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Arm","slots":[8]},{"id":"clan-er-medium-laser","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Center Torso","slots":[9]},{"id":"er-flamer","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Center Torso","slots":[10]},{"id":"er-flamer","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Head","slots":[3]},{"id":"double-heat-sink","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":false,"location":"Left Torso","slots":[3,4,5]},{"id":"double-heat-sink","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":false,"location":"Right Torso","slots":[3,4,5]},{"id":"light-machine-gun-ammo-half","isOmniPodMounted":false,"isRearMounted":false,"isRemovable":true,"location":"Right Torso","slots":[7]}],"era":"Early Republic","fluff":{"capabilities":"<p>Built on a Corean Model 000 endo-composite chassis and powered by a GM 200 XL engine, the Scarecrow achieves a top speed of 86 kph, supplemented by three Rawlings 80 jump jets providing 90 meters of jump capability. While not fast by medium BattleMech standards, the Scarecrow is more than quick enough to run down any conventional infantry formation. A compact gyroscope frees internal volume for the design\'s extensive weapons suite and electronic warfare systems.</p><p>The Scarecrow carries an impressive anti-infantry arsenal. Three ExoStar Pinnacle Clan-specification extended-range medium lasers provide accurate fire at range, while two Omicron 950 medium pulse lasers deliver punishing close-range salvos. Eight GM Ultralight Clan light machine guns, paired in two Corean Bulletstorm machine gun arrays, shred unarmored infantry with devastating efficiency. Two Zippo Longtorch extended-range flamers flush entrenched troops from cover, and two Federated Mantrap anti-battle armor pods ensure even armored infantry cannot safely close. Eight tons of StarGuard III armor with CASE II protection provides adequate survivability, while a Chameleon Light Polarization Shield and Bloodhound Active Probe allow the Scarecrow to hunt its prey undetected.</p><p>The Scarecrow\'s extreme specialization is also its greatest weakness. The design carries no weapons effective against hardened targets, leaving it dangerously vulnerable in any engagement against other BattleMechs or combat vehicles. Its armor, sufficient to shrug off small arms fire, offers little protection against autocannon or PPC fire, and the reliance on an XL engine means that a single unlucky torso hit can end the engagement. Pilots assigned to the Scarecrow must rely entirely on stealth and mobility to avoid enemy heavy assets, and any breakdown in situational awareness can prove fatal.</p>","deployment":"<p>The base UCU-F4 Scarecrow is fielded exclusively by specialized AFFS anti-infantry formations, typically operating in pairs or lances attached to larger combined-arms task forces. These units are deployed to contested worlds where enemy infantry concentrations threaten supply lines, forward bases, or civilian populations. The Scarecrow\'s stealth systems allow it to operate ahead of friendly lines, identifying and eliminating infantry formations before they can entrench or disperse. Field commanders value the design for its ability to clear urban districts and dense terrain that would otherwise require costly infantry-on-infantry operations, though its complete dependence on friendly units for protection against armored threats limits its independent operational range.</p>","history":"<p>The Scarecrow emerged from a classified Corean Enterprises program in the late thirty-first century, entering production in 3099. Incorporating both Clan and Inner Sphere technology, including Clan-specification weapons manufactured under license by Corean and General Motors, the design pushed the boundaries of what the AFFS was willing to field. The AFFS deliberately kept the design secret, officially denying its existence for over four decades. This secrecy reflected the political sensitivity surrounding a BattleMech designed explicitly to kill infantry, a role that attracted criticism from humanitarian organizations and foreign governments alike.</p><p>The most storied, if unverified, deployment of the Scarecrow took place on McComb over a fifteen-year period. Draconis Combine Mustered Soldiery infantrymen deployed to raid the world propagated the legend of the Dragon of Gorman Heights, a spectral figure of fire and steel said to appear and annihilate entire platoons of foot soldiers. While never officially confirmed, most analysts believe repeated Scarecrow deployments designed to attack DCMS infantry on a psychological scale reinforced this legend.</p><p>When the AFFS finally acknowledged the Scarecrow in the 3140s, humanitarian agencies condemned its deployment, arguing that a BattleMech designed solely to kill infantry crossed ethical boundaries. The AFFS largely dismissed these complaints, with defenders of the program citing the long history of anti-infantry designs stretching back to machines like the Piranha and the Stinger. Reports place Scarecrows along the Periphery March border, suggesting the AFFS intends to use them to dissuade pirate attacks, though the pressures of Capellan and Combine incursions make broader deployment likely only a matter of time.</p>","manufacturer":"Corean Enterprises","overview":"<p>The Scarecrow is a rare, mixed-technology medium BattleMech introduced in 3099 by Corean Enterprises at their Augusta facility. Designed exclusively for the Armed Forces of the Federated Suns, the Scarecrow was purpose-built for a single grim mission: the eradication of enemy infantry. Combining advanced technology from multiple sources, including Clan-specification weapons manufactured under license, the design is a deliberate and controversial approach to anti-infantry warfare that has drawn both praise from military planners and condemnation from humanitarian organizations. Few Scarecrows are known to exist, and the design has never been observed outside Federated Suns service.</p>","primaryFactory":"Augusta","systemManufacturer":{"ARMOR":"StarGuard","CHASSIS":"Corean","COMMUNICATIONS":"Achernar Electronics","ENGINE":"GM","JUMP_JET":"Rawlings","TARGETING":"Federated Stalker"}},"gyro":{"type":"COMPACT"},"heatSinks":{"count":10,"type":"DOUBLE"},"id":"","isOmni":false,"model":"UCU-F4","movement":{"enhancements":[],"jump":3,"jumpJetType":"STANDARD","walk":5},"mulId":6336,"role":"Brawler","rulesLevel":"STANDARD","schemaVersion":"1.0.0","structure":{"type":"ENDO_COMPOSITE"},"techBase":"MIXED","tonnage":40,"unitType":"BattleMech","variant":"UCU-F4","year":3099}';

// mm-data 50f7efef, Scarecrow UCU-F4.mtf:90,104. Both arrays are Clan.
// MegaMek 48fcb2f64, CLLightMGA.java:67–69. An unqualified name loads
// the Inner Sphere variant on this mixed design, even at the same total BV.
function withScarecrowClanArrays(fingerprint: string): string {
  const saved = JSON.parse(fingerprint);
  for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
    expect(saved.criticalSlots[arm][8]).toBe('Light Machine Gun Array');
    saved.criticalSlots[arm][8] = 'Clan Light Machine Gun Array';
  }
  return stringifyUnitSaveFingerprint(saved);
}

it('keeps pinned draft and source-cell save fingerprints independent of residual entries', () => {
  const state = loader.mapToUnitState(parseUnit(scarecrow), true);
  expect(finalMissing(state)).toHaveLength(16);
  expect(getUnitDraftFingerprint(state)).toBe(SCARECROW_DRAFT_LITERAL);
  // The fixture differs from the retained pre-A2 library literal only in
  // twelve native engine cells (A2), the persisted source quirks and
  // publication source (S1), the recovered Bloodhound and IS CASE II
  // mounts (PR-D1), the native RT:7 ammo token the real save writes
  // (instanceId-free BV projection), and the fixed-system cells with the
  // native arm actuator tokens (S2), and the stored era (DARK_AGE, not the
  // year's Early Republic) and UNOFFICIAL rules level an unedited save keeps
  // (row 2.2.35). Keep the old literal for receipt compatibility.
  expect(getUnitLibraryFingerprint(legacyCriticalSlots(state))).toBe(
    withScarecrowClanArrays(scarecrowSourceCells.libraryFingerprint),
  );
  // Writer 6 also retained these 16 previously empty positions.
  const expected = JSON.parse(scarecrowSourceCells.libraryFingerprint);
  for (const { location, slot, text } of SCARECROW_LOSS) {
    expect(expected.criticalSlots[location][slot]).toBeNull();
    expected.criticalSlots[location][slot] = text;
  }
  const previous = stringifyUnitSaveFingerprint(expected);
  const current = withScarecrowClanArrays(previous);
  expect(getUnitLibraryFingerprint(state)).toBe(current);
  const receipt = {
    id: 'scarecrow-before-qualified-names',
    version: 1,
    writerVersion: 6,
    fingerprint: previous,
    draftFingerprint: SCARECROW_DRAFT_LITERAL,
  };
  expect(receipt.writerVersion).toBeLessThan(LIBRARY_WRITER_VERSION);
  expect(
    getEditorSaveState({
      store: 'battlemech',
      state: { ...state, librarySave: receipt },
    }).library.state,
  ).toBe('saved-older-writer');
  const changedDiagnostics = {
    ...state,
    unrecoveredCriticalSlots: SCARECROW_LOSS,
  };
  expect(getUnitDraftFingerprint(changedDiagnostics)).toBe(
    SCARECROW_DRAFT_LITERAL,
  );
  expect(getUnitLibraryFingerprint(changedDiagnostics)).toBe(current);
});

it('pins the unchanged canonical editable snapshot independently of writer bytes', () => {
  const state = loader.mapToUnitState(parseUnit(scarecrow), true);
  const snapshot = getEditableUnitSnapshot(state);
  expect(
    stringifyUnitSaveFingerprint({
      ...snapshot,
      equipment: normalizeUnitSaveEquipmentIds(snapshot.equipment),
    }),
  ).toBe(SCARECROW_DRAFT_LITERAL);
});

it('recognizes an unchanged pre-A2 receipt through the real source-cell writer change', () => {
  const state = loader.mapToUnitState(parseUnit(scarecrow), true);
  const receipt = {
    id: 'pre-a2-scarecrow',
    version: 2,
    fingerprint: SCARECROW_LIBRARY_LITERAL,
    draftFingerprint: SCARECROW_DRAFT_LITERAL,
  };
  expect(getUnitDraftFingerprint(state)).toBe(SCARECROW_DRAFT_LITERAL);
  expect(getUnitLibraryFingerprint(state)).not.toBe(SCARECROW_LIBRARY_LITERAL);
  expect(
    getEditorSaveState({
      store: 'battlemech',
      state: { ...state, librarySave: receipt },
    }).library.state,
  ).toBe('saved-older-writer');
  expect(
    getEditorSaveState({
      store: 'battlemech',
      // A store edit sets isModified, as every editor action does.
      state: {
        ...state,
        model: 'UCU-F4 edited',
        isModified: true,
        librarySave: receipt,
      },
    }).library.state,
  ).toBe('changed');
  const current = createLibrarySaveReceipt(state, {
    id: receipt.id,
    version: 3,
  });
  expect(
    getEditorSaveState({
      store: 'battlemech',
      state: { ...state, librarySave: current },
    }).library.state,
  ).toBe('matched');
  const { draftFingerprint: _missing, ...legacy } = receipt;
  expect(
    getEditorSaveState({
      store: 'battlemech',
      state: { ...state, librarySave: legacy },
    }).library.state,
  ).toBe('unknown');
});

/** The pre-S1 writer: the same unit without the source facts S1 keeps. */
function withoutSourceOnlyFacts(state: UnitState): UnitState {
  const source = state.bvContext?.source;
  if (!source) throw new Error('Expected a loaded source');
  return {
    ...state,
    bvContext: {
      ...state.bvContext,
      source: Object.fromEntries(
        Object.entries(source).filter(
          ([key]) => !(SOURCE_ONLY_FACTS as readonly string[]).includes(key),
        ),
      ) as typeof source,
    },
  };
}

describe('library receipts from before the S1 writer version', () => {
  const opened = () => loader.mapToUnitState(parseUnit(scarecrow), false);
  const libraryState = (state: UnitState) =>
    getEditorSaveState({ store: 'battlemech', state }).library.state;
  /** A receipt the pre-S1 writer made: no writerVersion, no source facts. */
  const legacyReceipt = (
    state: UnitState,
    draftFingerprint = getUnitDraftFingerprint(state),
  ) => ({
    id: 'pre-s1-library-copy',
    version: 4,
    fingerprint: getUnitLibraryFingerprint(withoutSourceOnlyFacts(state)),
    draftFingerprint,
  });

  it('(a) reads a freshly opened unit whose saved form gains quirks as saved-older-writer', () => {
    const state = opened();
    expect(state.isModified).toBe(false);
    expect(state.bvContext?.source.quirks).toEqual(scarecrow.quirks);
    const receipt = legacyReceipt(state);
    expect(getUnitLibraryFingerprint(state)).not.toBe(receipt.fingerprint);
    expect(libraryState({ ...state, librarySave: receipt })).toBe(
      'saved-older-writer',
    );
    // Also when the receipt's draft baseline came from an older editor.
    expect(
      libraryState({
        ...state,
        librarySave: legacyReceipt(state, 'older-editor-draft'),
      }),
    ).toBe('saved-older-writer');
  });

  it('(b) reads the same receipt after a real edit as changed', () => {
    const store = createUnitStore(opened());
    const receipt = legacyReceipt(store.getState());
    store.setState({ librarySave: receipt });
    store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
    expect(store.getState().isModified).toBe(true);
    expect(libraryState(store.getState())).toBe('changed');
  });

  it('(c) reads a receipt from this writer as matched', () => {
    const state = opened();
    const receipt = createLibrarySaveReceipt(state, {
      id: 'current-library-copy',
      version: 5,
    });
    expect(receipt.writerVersion).toBe(LIBRARY_WRITER_VERSION);
    expect(libraryState({ ...state, librarySave: receipt })).toBe('matched');
  });

  it('(d) reads a legacy receipt on a unit S1 does not change as matched', () => {
    const state = loader.mapToUnitState(parseUnit(rifleman), false);
    expect(
      SOURCE_ONLY_FACTS.filter((key) => state.bvContext?.source[key]),
    ).toEqual([]);
    const receipt = legacyReceipt(state);
    expect(receipt.fingerprint).toBe(getUnitLibraryFingerprint(state));
    expect(libraryState({ ...state, librarySave: receipt })).toBe('matched');
  });
});

/** What the version-1 writer saved for Scarecrow: no crit-only Bloodhound or IS CASE II mount. */
function withoutPrD1Mounts(state: UnitState): UnitState {
  return {
    ...state,
    equipment: state.equipment.filter(
      (item) =>
        !['bloodhound-active-probe', 'caseii'].includes(item.equipmentId),
    ),
  };
}

describe('library receipts from before the PR-D1 writer version', () => {
  const opened = () => loader.mapToUnitState(parseUnit(scarecrow), false);
  const libraryState = (state: UnitState) =>
    getEditorSaveState({ store: 'battlemech', state }).library.state;
  const olderReceipt = (state: UnitState, writerVersion?: number) => {
    const before = withoutPrD1Mounts(state);
    return {
      id: 'pre-pr-d1-library-copy',
      version: 6,
      fingerprint: getUnitLibraryFingerprint(before),
      draftFingerprint: getUnitDraftFingerprint(before),
      ...(writerVersion === undefined ? {} : { writerVersion }),
    };
  };

  it.each([
    ['a version-1 receipt', 1],
    ['a legacy receipt', undefined],
  ] as const)(
    'reads %s on freshly opened Scarecrow as saved-older-writer',
    (_label, writerVersion) => {
      const state = opened();
      expect(state.isModified).toBe(false);
      const receipt = olderReceipt(state, writerVersion);
      expect(getUnitLibraryFingerprint(state)).not.toBe(receipt.fingerprint);
      expect(libraryState({ ...state, librarySave: receipt })).toBe(
        'saved-older-writer',
      );
    },
  );

  it.each([
    ['a version-1 receipt', 1],
    ['a legacy receipt', undefined],
  ] as const)(
    'reads %s after a real edit as changed',
    (_label, writerVersion) => {
      const store = createUnitStore(opened());
      store.setState({
        librarySave: olderReceipt(store.getState(), writerVersion),
      });
      store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
      expect(store.getState().isModified).toBe(true);
      expect(libraryState(store.getState())).toBe('changed');
    },
  );
});
