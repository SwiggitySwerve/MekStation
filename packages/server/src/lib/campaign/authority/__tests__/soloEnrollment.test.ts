import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';

import { applyPreset } from '@/lib/campaign/presetService';
import { loadStarMap } from '@/lib/starmap/starMap';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { DEFAULT_PILOT_SKILLS } from '@/types/pilot';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { createSoloCampaign } from '../soloCampaign';
import { SoloEnrollmentError, buildSoloEnrollment } from '../soloEnrollment';

let directory: string;
const database = () => getSQLiteService().getDatabase();
function reopen() {
  resetSQLiteService();
  resetPilotRepository();
  resetUnitRepository();
  resetVersionRepository();
  getSQLiteService({ path: join(directory, 'source.db') }).initialize();
}
// Enrolling rolls the first market, whose factory needs to know who holds the system.
beforeAll(async () => {
  await loadStarMap();
});

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mekstation-enroll-'));
  reopen();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetSQLiteService();
  rmSync(directory, { recursive: true, force: true });
});

const defaults = {
  baseId: 'mekstation',
  baseVersion: 1,
  overrides: {},
} as const;

function libraryPayload(leftArm: number): Record<string, unknown> {
  return {
    ...atlas,
    id: 'forged-inner-id',
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

/** A saved library design with version 1 (left arm 30) and version 2 (left arm 10). */
function saveCustomDesign(): string {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'AS7-ENROLL',
    data: libraryPayload(30),
  });
  if (!created.success || !created.data) throw new Error('create failed');
  const updated = getUnitRepository().update(created.data.id, {
    data: libraryPayload(10),
  });
  if (!updated.success) throw new Error('update failed');
  return created.data.id;
}

function company(designId: string): SoloEnrollment {
  return {
    name: 'Gray Death',
    description: '  Training cadre  ',
    campaignType: CampaignType.HOUSE_COMMAND,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits: [
      {
        id: 'unit-a',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        sourceVersion: 1,
        name: 'Atlas AS7-D',
        tonnage: 100,
      },
      // Legacy wizard shape: no source means canonical.
      {
        id: 'unit-b',
        unitRef: 'atlas-as7-d',
        name: 'Atlas AS7-D',
        tonnage: 100,
      },
      {
        id: 'unit-c',
        unitRef: designId,
        unitSource: 'custom',
        sourceVersion: 1,
        name: 'Atlas AS7-ENROLL',
        tonnage: 100,
      },
      {
        id: 'unit-d',
        unitRef: designId,
        unitSource: 'custom',
        sourceVersion: 2,
        name: 'Atlas AS7-ENROLL',
        tonnage: 100,
      },
    ],
    selectedPilots: [1, 2, 3, 4, 5].map((n) => ({
      id: `pilot-local-${n}`,
      name: `Typed Name ${n}`,
    })),
    pilotAssignments: {
      'unit-a': 'pilot-local-1',
      'unit-b': 'pilot-local-2',
      'unit-c': 'pilot-local-3',
      'unit-d': 'pilot-local-4',
    },
    selection: { ...defaults, overrides: { rangedPenaltyPerWound: 0 } },
  };
}

function inTransaction<T>(run: () => T): T {
  return database().transaction(run).immediate();
}

function enroll(
  input: unknown,
  mode: 'snapshot' | 'journal' = 'snapshot',
  campaignId = 'solo-enrolled-1',
) {
  return inTransaction(() => {
    const envelope = buildSoloEnrollment(campaignId, input as SoloEnrollment);
    const access = createSoloCampaign(
      envelope,
      mode,
      (input as SoloEnrollment).selection,
    );
    return { envelope, access };
  });
}

function expectNothingCommitted(campaignId = 'solo-enrolled-1') {
  expect(getPilotRepository().list()).toHaveLength(0);
  expect(readCampaign(campaignId).kind).toBe('not_found');
  const pinned = database()
    .prepare('SELECT COUNT(*) AS n FROM campaign_unit_assignment')
    .get() as { n: number };
  expect(pinned.n).toBe(0);
}

describe('buildSoloEnrollment', () => {
  it.each(['snapshot', 'journal'] as const)(
    'creates a %s campaign with pinned duplicate designs, one root force and reserve pilots',
    (mode) => {
      const designId = saveCustomDesign();
      const input = company(designId);
      const { envelope } = enroll(input, mode);
      const { body } = envelope;
      const roster = body.rosterProjection!;

      expect(envelope.version).toBe(0);
      expect(body.houseRules).toBeUndefined();
      expect(body.missions).toEqual([]);
      expect(roster).toMatchObject({
        campaignId: 'solo-enrolled-1',
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
      expect(body.id).toBe('solo-enrolled-1');
      expect(body.name).toBe('Gray Death');
      expect(body.description).toBe('Training cadre');
      expect(body.campaignType).toBe(CampaignType.HOUSE_COMMAND);
      const options = {
        ...applyPreset(CampaignPreset.STANDARD, CampaignType.HOUSE_COMMAND),
        soloDailyCosts: true,
        soloDayChecks: true,
        soloDayCare: true,
      };
      expect(body.options).toEqual(options);
      expect(body.finances.balance).toBe(options.startingFunds);

      // Duplicate designs keep distinct roster identities.
      expect(roster.units.map((unit) => unit.unitId)).toEqual([
        'unit-a',
        'unit-b',
        'unit-c',
        'unit-d',
      ]);
      expect(roster.units.map((unit) => unit.unitSource)).toEqual([
        'canonical',
        'canonical',
        'custom',
        'custom',
      ]);
      expect(roster.units.map((unit) => unit.sourceVersion)).toEqual([
        1, 1, 1, 2,
      ]);
      const forces = new Map(body.forces);
      expect(forces.size).toBe(1);
      expect(forces.get(body.rootForceId)?.unitIds).toEqual([
        'unit-a',
        'unit-b',
        'unit-c',
        'unit-d',
      ]);

      // Server-registered pilots with default statistics and wizard names.
      expect(roster.pilots.map((pilot) => pilot.pilotName)).toEqual([
        'MechWarrior 1',
        'MechWarrior 2',
        'MechWarrior 3',
        'MechWarrior 4',
        'MechWarrior 5',
      ]);
      for (const pilot of roster.pilots) {
        expect(pilot.pilotId).not.toMatch(/^pilot-local-/);
        const stored = getPilotRepository().getById(pilot.pilotId)!;
        expect(stored.skills).toEqual(DEFAULT_PILOT_SKILLS);
        expect(stored.career?.xp).toBe(0);
        expect(stored.name).toBe(pilot.pilotName);
        expect(stored.wounds).toBe(0);
        expect(pilot.wounds).toBe(0);
      }
      const byUnit = new Map(roster.units.map((unit) => [unit.unitId, unit]));
      roster.pilots.slice(0, 4).forEach((pilot, index) => {
        const unitId = ['unit-a', 'unit-b', 'unit-c', 'unit-d'][index];
        expect(pilot.assignedUnitId).toBe(unitId);
        expect(byUnit.get(unitId)?.pilotId).toBe(pilot.pilotId);
      });
      expect(roster.pilots[4].assignedUnitId).toBeUndefined();

      // Construction maxima from each pinned revision.
      const maxima = body.unitMaxStates!;
      expect(Object.keys(maxima).sort()).toEqual([
        'unit-a',
        'unit-b',
        'unit-c',
        'unit-d',
      ]);
      expect(maxima['unit-a'].designRevision).toBeUndefined();
      // Maintenance checks a server company's items and systems one by one.
      expect(
        new Set(
          maxima['unit-a'].mountedParts?.map((part) => part.componentType),
        ),
      ).toContain('engine');
      expect(maxima['unit-a'].maxArmorPerLocation).toEqual(
        maxima['unit-b'].maxArmorPerLocation,
      );
      expect(maxima['unit-c'].designRevision).toEqual({
        unitRef: designId,
        version: 1,
      });
      expect(maxima['unit-d'].designRevision).toEqual({
        unitRef: designId,
        version: 2,
      });
      const leftArm = (unitId: string) =>
        Object.entries(maxima[unitId].maxArmorPerLocation).find(([key]) =>
          /left.?arm/i.test(key),
        )?.[1];
      expect(leftArm('unit-c')).toBe(30);
      expect(leftArm('unit-d')).toBe(10);
      for (const limits of Object.values(maxima))
        expect(limits.newPrice?.cBills).toBeGreaterThan(0);

      // Committed by the caller's transaction: rules bound and designs pinned.
      const read = readCampaign('solo-enrolled-1');
      if (read.kind !== 'ok') throw new Error(read.kind);
      expect(read.record.body.activePreset).toBe(input.selectedPreset);
      expect(read.record.body.houseRules).toMatchObject({
        ...input.selection,
        revision: 1,
      });
      const digests = read.record.body.rosterProjection!.units.map((unit) => {
        const design = readAssignedDesign('solo-enrolled-1', unit, database());
        expect(design.kind).toBe('bound');
        return design.kind === 'bound' ? design.digest : '';
      });
      expect(new Set(digests).size).toBe(4);
    },
  );

  it('assigns the only pilot to the only unit, as the wizard does', () => {
    const input = company('unused');
    const { envelope } = enroll({
      ...input,
      selectedUnits: [input.selectedUnits[0]],
      selectedPilots: [input.selectedPilots[0]],
      pilotAssignments: {},
    });
    const roster = envelope.body.rosterProjection!;
    expect(roster.units[0].pilotId).toBe(roster.pilots[0].pilotId);
    expect(roster.pilots[0].assignedUnitId).toBe('unit-a');
  });

  it('gives each crew the trade of their unit, and a reserve that of a Mech pilot', () => {
    const input = company('unused');
    const { envelope } = enroll({
      ...input,
      selectedUnits: [
        input.selectedUnits[0],
        {
          id: 'tank',
          unitRef: 'vehicles:scorpion-light-tank',
          name: 'Scorpion Light Tank',
          tonnage: 25,
        },
      ],
      selectedPilots: input.selectedPilots.slice(0, 3),
      pilotAssignments: { 'unit-a': 'pilot-local-2', tank: 'pilot-local-1' },
    });
    expect(
      envelope.body.rosterProjection!.pilots.map((p) => p.primaryRole),
    ).toEqual(['Vehicle Driver', 'Pilot', 'Pilot']);
  });

  // Ids such as `constructor` pass the id grammar but name inherited keys.
  it.each(['constructor', 'toString', 'valueOf'])(
    'refuses an unassigned unit with the id %s before any write',
    (unitId) => {
      const input = company(saveCustomDesign());
      let thrown: unknown;
      try {
        enroll({
          ...input,
          selectedUnits: [
            { ...input.selectedUnits[0], id: unitId },
            input.selectedUnits[1],
          ],
          selectedPilots: input.selectedPilots.slice(0, 2),
          pilotAssignments: { 'unit-b': 'pilot-local-2' },
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(SoloEnrollmentError);
      expect((thrown as Error).message).toBe(
        'Assign a pilot to "Atlas AS7-D".',
      );
      expectNothingCommitted();
    },
  );

  it('refuses outside a transaction before registering any pilot', () => {
    expect(() =>
      buildSoloEnrollment('solo-enrolled-1', company(saveCustomDesign())),
    ).toThrow(/transaction/);
    expect(getPilotRepository().list()).toHaveLength(0);
  });

  it.each([
    ['an unknown canonical design', { unitRef: 'no-such-mech-zz9' }],
    ['an unsaved custom revision', { unitRef: 'DESIGN', sourceVersion: 99 }],
    [
      'a custom design under another family',
      { unitRef: 'vehicles:DESIGN', sourceVersion: 1 },
    ],
  ])('rolls back every write for %s', (_label, patch) => {
    const designId = saveCustomDesign();
    const input = company(designId);
    const unit = {
      ...input.selectedUnits[3],
      ...patch,
      unitRef: patch.unitRef.replace('DESIGN', designId),
    };
    if (!('sourceVersion' in patch)) {
      unit.unitSource = 'canonical';
      unit.sourceVersion = 1;
    }
    expect(() =>
      enroll({
        ...input,
        selectedUnits: [...input.selectedUnits.slice(0, 3), unit],
      }),
    ).toThrow(/unavailable|unsupported/i);
    expectNothingCommitted();
  });

  it('rolls back registered pilots when the vault refuses a later pilot', () => {
    const repository = getPilotRepository();
    const real = repository.create;
    jest
      .spyOn(repository, 'create')
      .mockImplementationOnce(real)
      .mockImplementationOnce(() => ({
        success: false,
        error: 'vault refused',
      }));
    expect(() => enroll(company(saveCustomDesign()))).toThrow(/vault refused/);
    jest.restoreAllMocks();
    expectNothingCommitted();
  });

  type Forge = (input: SoloEnrollment) => unknown;
  const forgeries: ReadonlyArray<readonly [string, Forge]> = [
    ['client funds', (input) => ({ ...input, startingFunds: 1e12 })],
    [
      'client authority',
      (input) => ({ ...input, authority: { role: 'source' } }),
    ],
    [
      'client house rules',
      (input) => ({ ...input, houseRules: input.selection }),
    ],
    [
      'embedded construction',
      (input) => ({
        ...input,
        selectedUnits: [{ ...input.selectedUnits[0], data: atlas }],
      }),
    ],
    [
      'pilot statistics',
      (input) => ({
        ...input,
        selectedPilots: [
          { ...input.selectedPilots[0], skills: { gunnery: 0, piloting: 0 } },
        ],
      }),
    ],
    [
      'a forged tonnage',
      (input) => ({
        ...input,
        selectedUnits: [{ ...input.selectedUnits[0], tonnage: 20 }],
        selectedPilots: [input.selectedPilots[0]],
        pilotAssignments: {},
      }),
    ],
    [
      'a canonical ref claimed as custom',
      (input) => ({
        ...input,
        selectedUnits: [{ ...input.selectedUnits[0], unitSource: 'custom' }],
        selectedPilots: [input.selectedPilots[0]],
        pilotAssignments: {},
      }),
    ],
    [
      'a custom ref claimed as canonical',
      (input) => ({
        ...input,
        selectedUnits: [
          {
            ...input.selectedUnits[2],
            unitSource: 'canonical',
            sourceVersion: 1,
          },
        ],
        selectedPilots: [input.selectedPilots[0]],
        pilotAssignments: {},
      }),
    ],
    [
      'a custom ref without a saved version',
      (input) => ({
        ...input,
        selectedUnits: [
          { ...input.selectedUnits[2], sourceVersion: undefined },
        ],
        selectedPilots: [input.selectedPilots[0]],
        pilotAssignments: {},
      }),
    ],
    [
      'a canonical ref with a library revision',
      (input) => ({
        ...input,
        selectedUnits: [{ ...input.selectedUnits[0], sourceVersion: 2 }],
        selectedPilots: [input.selectedPilots[0]],
        pilotAssignments: {},
      }),
    ],
    [
      'duplicate roster ids',
      (input) => ({
        ...input,
        selectedUnits: [
          input.selectedUnits[0],
          { ...input.selectedUnits[1], id: 'unit-a' },
        ],
        pilotAssignments: { 'unit-a': 'pilot-local-1' },
      }),
    ],
    [
      'duplicate pilot ids',
      (input) => ({
        ...input,
        selectedPilots: [
          ...input.selectedPilots,
          { ...input.selectedPilots[0], name: 'Twin' },
        ],
      }),
    ],
    [
      'a roster id reused as a pilot id',
      (input) => ({
        ...input,
        selectedPilots: [...input.selectedPilots, { id: 'unit-a', name: 'X' }],
      }),
    ],
    [
      'an assignment to an unknown pilot',
      (input) => ({
        ...input,
        pilotAssignments: {
          ...input.pilotAssignments,
          'unit-d': 'pilot-forged',
        },
      }),
    ],
    [
      'an assignment from an unknown unit',
      (input) => ({
        ...input,
        pilotAssignments: {
          ...input.pilotAssignments,
          'unit-forged': 'pilot-local-5',
        },
      }),
    ],
    [
      'one pilot in two units',
      (input) => ({
        ...input,
        pilotAssignments: {
          ...input.pilotAssignments,
          'unit-d': 'pilot-local-1',
        },
      }),
    ],
    [
      'an unassigned unit',
      (input) => {
        const { 'unit-d': _dropped, ...rest } = input.pilotAssignments;
        return { ...input, pilotAssignments: rest };
      },
    ],
    [
      'no units',
      (input) => ({ ...input, selectedUnits: [], pilotAssignments: {} }),
    ],
    [
      'no pilots',
      (input) => ({ ...input, selectedPilots: [], pilotAssignments: {} }),
    ],
    ['a blank name', (input) => ({ ...input, name: '   ' })],
    [
      'an unknown rules base',
      (input) => ({ ...input, selection: { ...input.selection, extra: 1 } }),
    ],
  ];

  it.each(forgeries)('refuses %s and commits nothing', (_label, forge) => {
    const input = company(saveCustomDesign());
    expect(() => enroll(forge(input))).toThrow();
    expectNothingCommitted();
  });

  it('keeps the House the force serves, which only a House or Clan force has', () => {
    const input = { ...company(saveCustomDesign()), homeFaction: 'Davion' };
    expect(() =>
      enroll({ ...input, campaignType: CampaignType.MERCENARY }),
    ).toThrow();
    expect(() =>
      enroll({ ...input, homeFaction: CampaignType.PIRATE }),
    ).toThrow();
    expect(enroll(input).envelope.body.factionId).toBe('Davion');
  });

  it('gives a reserve the trade the wizard chose', () => {
    const input = company(saveCustomDesign());
    const taken = new Set(Object.values(input.pilotAssignments));
    const { envelope } = enroll({
      ...input,
      selectedPilots: input.selectedPilots.map((pilot) => ({
        ...pilot,
        trade: CampaignPersonnelRole.VEHICLE_DRIVER,
      })),
    });
    const { pilots } = envelope.body.rosterProjection!;
    expect(pilots.map(({ primaryRole }) => primaryRole)).toEqual(
      input.selectedPilots.map(({ id }) =>
        taken.has(id)
          ? CampaignPersonnelRole.PILOT
          : CampaignPersonnelRole.VEHICLE_DRIVER,
      ),
    );
    expect(taken.size).toBeLessThan(pilots.length);
  });

  it('refuses a malformed campaign id', () => {
    expect(() =>
      enroll(company(saveCustomDesign()), 'snapshot', ' spaced id'),
    ).toThrow();
    expect(getPilotRepository().list()).toHaveLength(0);
  });
});
