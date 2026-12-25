import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { findEra } from '@/services/units/EnumParserRegistry';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { scanCrits } from '@/utils/construction/validate-bv-crit-scan';
import { deriveBvHeatAndMovement } from '@/utils/construction/validate-bv-movement-derived';
import { mapArmorType } from '@/utils/construction/validate-bv-unit-derived';
import {
  getSaveEra,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import type { IRawSerializedUnit } from '../types';

import { getCriticalSlotsForLocation } from '../criticalSlotGrid';
import { groupCriticalSlotNoticeEntries } from '../criticalSlotNoticeGroups';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';
import {
  byPosition,
  cells,
  legacyCriticalSlots,
  lostCells,
  sourceOnly,
} from './criticalSlotSave.test-support';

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

const BATTLEMECHS = join(process.cwd(), 'public/data/units/battlemechs');
const loader = new UnitLoaderService();

function load(file: string, isCanonical = true) {
  const source = parseUnit(
    JSON.parse(readFileSync(join(BATTLEMECHS, `${file}.json`), 'utf8')),
  );
  return { source, state: loader.mapToUnitState(source, isCanonical) };
}
function saveAndReopen(state: UnitState) {
  const saved = serializeCustomUnitState(state, {
    id: 'notice-evidence',
    chassis: state.chassis,
    variant: state.model,
    era: getSaveEra(state.year, state.bvContext?.types),
  });
  const reopened = loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  return { saved, reopened };
}
function roundTrip(file: string) {
  const { source, state } = load(file);
  return { source, state, ...saveAndReopen(state) };
}

function unpreservableRoundTrip(file: string, isCanonical = true) {
  const { source, state } = load(file, isCanonical);
  const legacy = legacyCriticalSlots(state);
  return { source, state, legacy, ...saveAndReopen(legacy) };
}
const savedCell = (
  saved: { criticalSlots?: IRawSerializedUnit['criticalSlots'] },
  { location, slot }: IUnrecoveredCriticalSlot,
) => getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot] ?? null;

function metrics(state: UnitState) {
  const input = buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
    ),
  );
  const scan = scanCrits(input, input.id);
  const bv = calculateUnitBV(input, input.id);
  if (!bv.breakdown) throw new Error('Missing BV evidence breakdown');
  return {
    input,
    scan,
    movement: deriveBvHeatAndMovement(
      input,
      scan,
      scan.detectedArmorType || mapArmorType(input.armor.type),
    ),
    bv: { ...bv, breakdown: bv.breakdown },
  };
}
type Metrics = ReturnType<typeof metrics>;

it('CASE protection and BV survive save/reopen: King Crab KGC-000', () => {
  const { state, reopened } = roundTrip(
    '2-star-league/advanced/King Crab KGC-000',
  );
  const before = metrics(state),
    after = metrics(reopened);
  // PR-D1 recovers crit-only CASE: protection and BV now survive save/reopen.
  expect(before.scan.caseLocs).toEqual(expect.arrayContaining(['LT', 'RT']));
  expect(after.scan.caseLocs).toEqual(before.scan.caseLocs);
  expect(after.bv.breakdown.totalExplosivePenalty).toBe(
    before.bv.breakdown.totalExplosivePenalty,
  );
  expect(after.bv.bv).toBe(before.bv.bv);
  expect(state.unrecoveredCriticalSlots?.map((e) => e.text)).not.toContain(
    'ISCASE',
  );
});

// A listed ISCASE is always recovered, so the state a loader would produce when
// it leaves both CASE cells unrecovered is constructed from the real load: same
// unit, CASE mounts absent, their cells in the residual. It then goes through
// the real notice grouping and the real save/reopen path.
it('CASE protection and BV are lost when CASE stays unrecovered: King Crab KGC-000', () => {
  const { source, state: loaded } = load(
    '2-star-league/advanced/King Crab KGC-000',
  );
  const caseMounts = loaded.equipment.filter((e) => e.equipmentId === 'case');
  expect(caseMounts).toHaveLength(2);
  const unrecovered = caseMounts.map((e) => ({
    text: 'ISCASE',
    location: e.location!,
    slot: e.slots![0],
  }));
  const state: UnitState = {
    ...loaded,
    equipment: loaded.equipment.filter((e) => e.equipmentId !== 'case'),
    unrecoveredCriticalSlots: [
      ...(loaded.unrecoveredCriticalSlots ?? []),
      ...unrecovered,
    ],
  };

  const caseKind = groupCriticalSlotNoticeEntries(
    state.unrecoveredCriticalSlots ?? [],
    source,
  )
    .flatMap((group) => group.kinds)
    .find((kind) => kind.kind === 'case');
  expect(caseKind?.entries).toEqual(unrecovered);
  expect(caseKind?.effects.map((e) => e.effect.consequence)).toEqual([
    'Ammo explosion protection is lost; BV changes.',
  ]);

  const { saved, reopened } = saveAndReopen(state);
  for (const entry of unrecovered) expect(savedCell(saved, entry)).toBeNull();
  expect(reopened.equipment.some((e) => e.equipmentId === 'case')).toBe(false);
  const before = metrics(loaded),
    after = metrics(reopened);
  expect(before.scan.caseLocs).toEqual(expect.arrayContaining(['LT', 'RT']));
  expect(after.scan.caseLocs).toEqual([]);
  expect(after.bv.breakdown.totalExplosivePenalty).toBeGreaterThan(
    before.bv.breakdown.totalExplosivePenalty ?? 0,
  );
  expect(after.bv.bv).not.toBe(before.bv.bv);
});

// The consequence evidence below saves an unpreservable state (see
// `unpreservable`); the real load keeps the same cells as source-only
// placements, proven in the 1.2.3a section at the end of this file.
it.each([
  [
    'MASC run MP: Celerity CLR-03-O',
    '6-dark-age/standard/Celerity CLR-03-O',
    'runMP',
    32,
    24,
  ],
  [
    'Supercharger run MP: Warwolf H',
    '6-dark-age/experimental/Warwolf H',
    'runMP',
    10,
    8,
  ],
  [
    'Partial Wing jump and heat: Butcherbird A',
    '6-dark-age/experimental/Butcherbird A',
    'jumpMP',
    10,
    8,
  ],
] as const)('%s', (name, file, property, initial, final) => {
  const { state, reopened } = unpreservableRoundTrip(file);
  const before = metrics(state),
    after = metrics(reopened);
  expect(before.movement[property]).toBe(initial);
  expect(after.movement[property]).toBe(final);
  if (name.startsWith('Partial Wing')) {
    expect(before.movement.heatDiss).toBe(23);
    expect(after.movement.heatDiss).toBe(20);
  }
});

const TSM_TOKEN = 'Triple Strength Myomer';
const residualTsm = (state: UnitState) =>
  state.unrecoveredCriticalSlots?.filter((e) => e.text === TSM_TOKEN) ?? [];

// Complete standard TSM cells install the system (distributedEnhancementRecovery).
it('TSM walk and run MP retained: Seraph C-SRP-O Invictus', () => {
  const { state, reopened } = roundTrip(
    '5-civil-war/advanced/Seraph C-SRP-O Invictus',
  );
  const before = metrics(state),
    after = metrics(reopened);
  expect(residualTsm(state)).toEqual([]);
  expect([state.enhancement, reopened.enhancement]).toEqual([
    MovementEnhancementType.TSM,
    MovementEnhancementType.TSM,
  ]);
  expect([before.movement.bvWalk, before.movement.runMP]).toEqual([4, 6]);
  expect([after.movement.bvWalk, after.movement.runMP]).toEqual([4, 6]);
});

// A Supercharger beside TSM keeps the editor's one-enhancement guard. When the
// TSM cells cannot be kept, the save drops them and the walk bonus is lost.
it('TSM walk MP lost while TSM stays unrecovered: Daedalus DAD-4A', () => {
  const { state, legacy, reopened } = unpreservableRoundTrip(
    '4-clan-invasion/standard/Daedalus DAD-4A',
  );
  const before = metrics(state),
    after = metrics(reopened);
  expect(residualTsm(legacy)).toHaveLength(6);
  expect(state.enhancement).toBeNull();
  // Daedalus walks 6; TSM's BV walk bonus is the 7th MP.
  expect(before.movement.bvWalk).toBe(7);
  expect(after.movement.bvWalk).toBe(6);
});

it('UMU underwater MP: Arctic Fox AF1U', () => {
  const { state, reopened } = unpreservableRoundTrip(
    '5-civil-war/standard/Arctic Fox AF1U',
  );
  expect(metrics(state).scan.umuMP).toBe(5);
  expect(metrics(reopened).scan.umuMP).toBe(0);
});
it('standard jump MP and heat retained: Scarecrow UCU-F4', () => {
  const { state, legacy, reopened } = unpreservableRoundTrip(
    '6-dark-age/standard/Scarecrow UCU-F4',
  );
  const before = metrics(state),
    after = metrics(reopened);
  expect(
    legacy.unrecoveredCriticalSlots?.filter((e) => e.text === 'Jump Jet'),
  ).toHaveLength(3);
  expect(before.movement.jumpMP).toBe(3);
  expect(after.movement.jumpMP).toBe(3);
  expect(after.bv.breakdown.moveHeat).toBe(before.bv.breakdown.moveHeat);
});
it('improved jump heat lost: Nova Cat F', () => {
  const { state, reopened } = unpreservableRoundTrip(
    '5-civil-war/advanced/Nova Cat F',
  );
  const before = metrics(state),
    after = metrics(reopened);
  expect(before.scan.hasImprovedJJ).toBe(true);
  expect(after.scan.hasImprovedJJ).toBe(false);
  expect(after.movement.jumpMP).toBe(before.movement.jumpMP);
  expect(before.bv.breakdown.moveHeat).toBe(3);
  expect(after.bv.breakdown.moveHeat).toBe(6);
});
it('supercooled myomer heat lost: Wendigo-XR (Prime)', () => {
  const { state, reopened } = unpreservableRoundTrip(
    '6-dark-age/standard/Wendigo-XR (Prime)',
  );
  const before = metrics(state),
    after = metrics(reopened);
  expect(before.scan.hasSCM).toBe(true);
  expect(after.scan.hasSCM).toBe(false);
  expect(before.bv.breakdown.moveHeat).toBe(0);
  expect(after.bv.breakdown.moveHeat).toBe(2);
});
it.each([
  [
    'Tracks and Conversion Gear identity: Boreas A',
    '6-dark-age/experimental/Boreas A',
    ['Tracks', 'Conversion Gear'],
  ],
  [
    'wheel identity: Notos A',
    '6-dark-age/experimental/Notos A',
    ['QuadVee Wheels'],
  ],
  [
    'turret identity: Sarath SRTH-1O',
    '6-dark-age/experimental/Sarath SRTH-1O',
    ['ISQuadTurret'],
  ],
] as const)('%s', (_name, file, texts) => {
  const { state, legacy, reopened, saved } = unpreservableRoundTrip(file);
  for (const text of texts) {
    const entries =
      legacy.unrecoveredCriticalSlots?.filter((e) => e.text === text) ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(savedCell(saved, entry)).toBeNull();
    expect(reopened.equipment.some((e) => e.name === text)).toBe(false);
  }
  expect(reopened.configuration).toBe(state.configuration);
});
it.each([
  ['2-star-league/advanced/King Crab KGC-000'],
  ['6-dark-age/standard/Scarecrow UCU-F4'],
  ['6-dark-age/standard/Celerity CLR-03-O'],
])('marker configuration retained: %s', (file) => {
  const { state, reopened } = unpreservableRoundTrip(file);
  expect(reopened.armorType).toBe(state.armorType);
  expect(reopened.armorAllocation).toEqual(state.armorAllocation);
  expect(reopened.internalStructureType).toBe(state.internalStructureType);
  expect(reopened.tonnage).toBe(state.tonnage);
});
it('weapon mounts retained: Uni ATAE-70 ArtilleryMech', () => {
  const { state, legacy, reopened } = unpreservableRoundTrip(
    '6-dark-age/standard/Uni ATAE-70 ArtilleryMech',
  );
  expect(
    legacy.unrecoveredCriticalSlots?.filter((e) => e.text === 'ISThumper'),
  ).toHaveLength(15);
  expect(
    state.equipment.filter((e) => e.equipmentId === 'isthumper-registry'),
  ).toHaveLength(2);
  expect(
    reopened.equipment.filter((e) => e.equipmentId === 'isthumper-registry'),
  ).toHaveLength(2);
});

// These tests establish loss of cells only. They deliberately make no capability
// claim; the corresponding notice must explicitly say the effect is unestablished.
it.each([
  [
    'unestablished electronics (Chameleon): Scarecrow UCU-F4',
    '6-dark-age/standard/Scarecrow UCU-F4',
    // Bloodhound is recovered since PR-D1; Chameleon (spread) still is not.
    'Chameleon Light Polarization Shield',
  ],
  [
    'unestablished cargo: Uni ATAE-70 ArtilleryMech',
    '6-dark-age/standard/Uni ATAE-70 ArtilleryMech',
    'Cargo:SIZE:1.0',
  ],
  [
    'unestablished ammo: Dig Lord RCL-4 MiningMech',
    '4-clan-invasion/experimental/Dig Lord RCL-4 MiningMech',
    'ISFluidGun Ammo',
  ],
  [
    'unestablished heat sinks: Jabberwocky JAW-65A EngineerMech',
    '1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
    'Heat Sink',
    // The published unit mounts them; a saved design that lists none does not.
    false,
  ],
  [
    'unestablished miscellaneous: Jabberwocky JAW-65A EngineerMech',
    '1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
    'Environmental Sealing (Mech)',
  ],
  [
    'unestablished head turret: Quickdraw QKD-8X',
    '5-civil-war/standard/Quickdraw QKD-8X',
    'ISHeadTurret',
  ],
  [
    'unestablished LAM fuel tank: UrbanMech LAM UM-A07',
    '5-civil-war/experimental/UrbanMech LAM UM-A07',
    'LAM Fuel Tank',
  ],
  [
    'unestablished system boundary: Screamer LAM SCR-1X-LAM',
    '2-star-league/advanced/Screamer LAM SCR-1X-LAM',
    'Avionics',
  ],
] as const)('%s', (_name, file, text, isCanonical: boolean = true) => {
  const { legacy, saved } = unpreservableRoundTrip(file, isCanonical);
  const entries =
    legacy.unrecoveredCriticalSlots?.filter((e) => e.text === text) ?? [];
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) expect(savedCell(saved, entry)).toBeNull();
});

describe('1.2.3a: source placements the editor cannot edit survive an unedited save', () => {
  /** The token's stored cells are source-only, saved verbatim and reopened as such. */
  function expectKept(file: string, token: string) {
    const { state, saved, reopened } = roundTrip(file);
    const kept = sourceOnly(state).filter((e) => e.text === token);
    expect(kept.length).toBeGreaterThan(0);
    expect(cells(state.unrecoveredCriticalSlots)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ text: token })]),
    );
    for (const entry of kept) expect(savedCell(saved, entry)).toBe(token);
    expect(byPosition(sourceOnly(reopened))).toEqual(
      byPosition(sourceOnly(state)),
    );
    expect(reopened.unrecoveredCriticalSlots ?? []).toEqual([]);
    // No second installation: the reopened mounts are the loaded mounts.
    expect(reopened.equipment.map((e) => e.equipmentId).sort()).toEqual(
      state.equipment.map((e) => e.equipmentId).sort(),
    );
    return { state, saved, reopened };
  }

  it.each([
    [
      'Partial Wing jump and heat',
      '6-dark-age/experimental/Butcherbird A',
      'CLPartialWing',
      (m: Metrics) => [m.movement.jumpMP, m.movement.heatDiss],
      [10, 23],
    ],
    [
      'standard jet placement',
      '6-dark-age/standard/Scarecrow UCU-F4',
      'Jump Jet',
      (m: Metrics) => [m.movement.jumpMP, m.bv.breakdown.moveHeat],
      [3, expect.any(Number)],
    ],
    [
      'TSM beside a Supercharger: BV walk',
      '4-clan-invasion/standard/Daedalus DAD-4A',
      TSM_TOKEN,
      (m: Metrics) => m.movement.bvWalk,
      7,
    ],
    [
      'UMU underwater MP',
      '5-civil-war/standard/Arctic Fox AF1U',
      'UMU (OMNIPOD)',
      (m: Metrics) => m.scan.umuMP,
      5,
    ],
    [
      'improved jump heat',
      '5-civil-war/advanced/Nova Cat F',
      'Improved Jump Jet (OMNIPOD)',
      (m: Metrics) => [m.scan.hasImprovedJJ, m.bv.breakdown.moveHeat],
      [true, 3],
    ],
    [
      'supercooled myomer heat',
      '6-dark-age/standard/Wendigo-XR (Prime)',
      'ISSuperCooledMyomer',
      (m: Metrics) => [m.scan.hasSCM, m.bv.breakdown.moveHeat],
      [true, 0],
    ],
  ] as const)('keeps %s and BV: %s', (_name, file, token, pick, expected) => {
    const { state, reopened } = expectKept(file, token);
    const before = metrics(state),
      after = metrics(reopened);
    expect(pick(before)).toEqual(expected);
    expect(pick(after)).toEqual(pick(before));
    expect(after.bv.bv).toBe(before.bv.bv);
  });

  it('keeps TSM beside a Supercharger without installing a second enhancement: Daedalus DAD-4A', () => {
    const { state, reopened } = expectKept(
      '4-clan-invasion/standard/Daedalus DAD-4A',
      TSM_TOKEN,
    );
    expect(sourceOnly(state).filter((e) => e.text === TSM_TOKEN)).toHaveLength(
      6,
    );
    expect([state.enhancement, reopened.enhancement]).toEqual([null, null]);
  });

  it.each([
    ['6-dark-age/experimental/Boreas A', ['Tracks', 'Conversion Gear']],
    ['6-dark-age/experimental/Notos A', ['QuadVee Wheels']],
    ['6-dark-age/experimental/Sarath SRTH-1O', ['ISQuadTurret']],
    [
      '6-dark-age/standard/Scarecrow UCU-F4',
      ['Chameleon Light Polarization Shield'],
    ],
    [
      '6-dark-age/standard/Uni ATAE-70 ArtilleryMech',
      ['ISThumper', 'Cargo:SIZE:1.0'],
    ],
    [
      '4-clan-invasion/experimental/Dig Lord RCL-4 MiningMech',
      ['ISFluidGun Ammo'],
    ],
    [
      '1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
      ['Environmental Sealing (Mech)'],
    ],
    ['5-civil-war/standard/Quickdraw QKD-8X', ['ISHeadTurret']],
    ['5-civil-war/experimental/UrbanMech LAM UM-A07', ['LAM Fuel Tank']],
    ['2-star-league/advanced/Screamer LAM SCR-1X-LAM', ['Avionics']],
    ['2-star-league/advanced/King Crab KGC-000', ['IS Ferro-Fibrous']],
  ] as const)('keeps identity cells and BV: %s', (file, tokens) => {
    let kept: ReturnType<typeof expectKept> | undefined;
    for (const token of tokens) kept = expectKept(file, token);
    if (!kept) throw new Error('No token checked');
    expect(metrics(kept.reopened).bv.bv).toBe(metrics(kept.state).bv.bv);
    expect(kept.reopened.configuration).toBe(kept.state.configuration);
  });

  it.each([
    ['6-dark-age/standard/Celerity CLR-03-O', 'ISMASC'],
    ['6-dark-age/experimental/Warwolf H', 'Supercharger (OMNIPOD)'],
  ] as const)('keeps a standalone source enhancement on %s', (file, token) => {
    const { state, reopened } = expectKept(file, token);
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(metrics(reopened).movement.runMP).toBe(
      metrics(state).movement.runMP,
    );
    expect(metrics(reopened).bv.bv).toBe(metrics(state).bv.bv);
  });

  it('a second unedited save writes the same grid: Daedalus DAD-4A', () => {
    const { reopened, saved } = roundTrip(
      '4-clan-invasion/standard/Daedalus DAD-4A',
    );
    expect(saveAndReopen(reopened).saved.criticalSlots).toEqual(
      saved.criticalSlots,
    );
  });
});

const isTsmToken = (token: string) => {
  const lower = token.toLowerCase();
  return (
    (lower.includes('triple strength myomer') ||
      ['tsm', 'istsm', 'cltsm'].includes(lower)) &&
    !lower.includes('industrial') &&
    !lower.includes('prototype')
  );
};
const tokensOf = (file: string): string[] => {
  const raw = JSON.parse(
    readFileSync(join(BATTLEMECHS, `${file}.json`), 'utf8'),
  ) as { criticalSlots?: Record<string, (string | null)[]> };
  return Object.values(raw.criticalSlots ?? {}).flatMap((slots) =>
    slots.filter((token): token is string => !!token),
  );
};
const TSM_DESIGNS = (readdirSync(BATTLEMECHS, { recursive: true }) as string[])
  .filter((path) => path.endsWith('.json'))
  .map((path) => path.replace(/\\/g, '/').slice(0, -'.json'.length))
  .filter((file) => tokensOf(file).some(isTsmToken))
  .sort();
const TSM_SUPERCHARGER_DESIGNS = TSM_DESIGNS.filter((file) =>
  tokensOf(file).some((token) => /supercharger/i.test(token)),
);

it('pins the 1.2.3a TSM census: 144 designs, ten with a Supercharger', () => {
  expect(TSM_DESIGNS).toHaveLength(144);
  expect(TSM_SUPERCHARGER_DESIGNS).toEqual([
    '4-clan-invasion/standard/Daedalus DAD-4A',
    '4-clan-invasion/standard/Mantis MTS-L',
    '6-dark-age/advanced/Kontio Unknown',
    '6-dark-age/experimental/Caesar CES-5D',
    '6-dark-age/experimental/Jade Hawk JHK-03',
    '6-dark-age/experimental/Jinggau JN-G9B',
    '6-dark-age/experimental/Thug THG-13U',
    '6-dark-age/standard/Ryoken III-XP B',
    "6-dark-age/standard/Ti Ts'ang TSG-10L",
    "6-dark-age/standard/Ti Ts'ang TSG-9DDC",
  ]);
});

// 1.2.3a census: every TSM design keeps its TSM cells and BV through an
// unedited save, including source-only cells and native armor types.
it.each(TSM_DESIGNS)('TSM census keeps cells and BV: %s', (file) => {
  const { source, state, saved, reopened } = roundTrip(file);
  const reopenedSource = reopened.bvContext?.source;
  if (!reopenedSource) throw new Error('Missing reopened source');
  expect(reopened.armorAllocation).toEqual(state.armorAllocation);
  expect(reopenedSource.armor?.type).toBe(source.armor?.type);
  expect(reopenedSource.armor?.typeByLocation).toEqual(
    source.armor?.typeByLocation,
  );
  if (source.era)
    expect(findEra(reopenedSource.era ?? '', reopenedSource.year)).toBe(
      findEra(source.era, source.year),
    );
  expect(lostCells(source, reopenedSource)).toEqual([]);
  expect(state.unrecoveredCriticalSlots).toEqual([]);
  for (const entry of sourceOnly(state))
    expect(savedCell(saved, entry)).toBe(entry.text);
  if (TSM_SUPERCHARGER_DESIGNS.includes(file)) {
    expect(sourceOnly(state).filter((e) => isTsmToken(e.text))).toHaveLength(6);
  } else {
    expect(state.enhancement).toBe(MovementEnhancementType.TSM);
  }
  expect(reopened.enhancement).toBe(state.enhancement);
  expect(reopened.equipment.map((e) => e.equipmentId).sort()).toEqual(
    state.equipment.map((e) => e.equipmentId).sort(),
  );
  expect(metrics(reopened).bv.bv).toBe(metrics(state).bv.bv);
});
