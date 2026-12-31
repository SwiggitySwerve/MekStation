import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { initialRosterPilotEntry } from '@/lib/campaign/wizard/wizardEnrollment';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { readSoloScenario } from '@/services/campaignPersistence/SoloBattleStore';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { ForcePosition, ForceType } from '@/types/force';
import { UnsupportedBattleUnitError } from '@/types/unit/CombatUnitFamily';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { materializeSoloDeployment } from '../materializeSoloDeployment';
import { opponentCanFight } from '../opponentCanFight';
import { previewSoloEncounter } from '../soloEncounter';
import { createSoloPilot, withSoloDatabase } from './soloFixture';
import { saveProgress } from './soloOperationsFixture';

withSoloDatabase();
const db = () => getSQLiteService().getDatabase();

const campaignId = 'campaign-materialize';
const missionId = 'contract-7';
const scenarioId = 'scenario-raid';
const forceId = 'command-lance';
const reserveForceId = 'reserve-lance';
const repeatRef = 'awesome-aws-8q';
const customRef = 'custom-pinned-atlas';
const lance = ['unit-a', 'unit-b', 'unit-pinned'] as const;

function rosterPilot(pilotId: string, name: string, unitId: string) {
  return {
    ...initialRosterPilotEntry(pilotId, name, '3025-01-01'),
    assignedUnitId: unitId,
  };
}

/** Extra command-force units for capacity cases, after the first three. */
const extraUnitIds = (count: number) =>
  Array.from({ length: count }, (_, index) => `unit-extra-${index + 1}`);

/** Two copies of one design, one pinned custom copy and a reserve unit. */
function setupCampaign(
  mode: 'snapshot' | 'journal',
  extraUnits = 0,
  unitCombatStates = {},
  commandedUnit?: string,
  extraRef = repeatRef,
) {
  const base = buildPopulatedCampaign();
  const template = [...base.forces.values()][0];
  const extras = extraUnitIds(extraUnits);
  const pilots: Record<string, string> = {
    'unit-a': createSoloPilot('Evelyn', 3),
    'unit-b': createSoloPilot('Mara', 4),
    'unit-pinned': createSoloPilot('Ike', 4),
    'unit-reserve': createSoloPilot('Sol', 5),
    ...Object.fromEntries(
      extras.map((unitId, index) => [
        unitId,
        createSoloPilot(`Extra ${index + 1}`, 4),
      ]),
    ),
  };
  const canonical = getNodeCanonicalUnitService().getByIdSync(repeatRef, {
    strict: true,
  })!;
  const units = [
    { unitId: 'unit-a', unitRef: repeatRef },
    { unitId: 'unit-b', unitRef: repeatRef },
    {
      unitId: 'unit-pinned',
      unitRef: customRef,
      unitSource: 'custom' as const,
      sourceVersion: 3,
    },
    { unitId: 'unit-reserve', unitRef: repeatRef },
    ...extras.map((unitId) => ({ unitId, unitRef: extraRef })),
  ].map((unit) => ({
    unitSource: 'canonical' as const,
    ...unit,
    pilotId: pilots[unit.unitId],
    unitName: canonical.chassis,
    chassisVariant: canonical.variant,
    readiness: 'Ready' as const,
  }));
  writeCampaignUnitConstruction(db(), {
    campaignId,
    unitId: 'unit-pinned',
    unitRef: customRef,
    unitSource: 'custom',
    sourceVersion: 3,
    data: JSON.stringify({
      ...atlas,
      id: customRef,
      chassis: 'Atlas',
      variant: 'Pinned',
    }),
  });
  const mission = createContract({
    id: missionId,
    name: 'Supply Raid',
    employerId: 'house',
    targetId: 'pirates',
    scenarioIds: [scenarioId, 'scenario-hold'],
    status: MissionStatus.ACTIVE,
  });
  const envelope = buildSerializedCampaign(
    {
      ...base,
      id: campaignId,
      forces: new Map([
        [forceId, { ...template, id: forceId, unitIds: [...lance, ...extras] }],
        [
          reserveForceId,
          { ...template, id: reserveForceId, unitIds: ['unit-reserve'] },
        ],
      ]),
      rootForceId: forceId,
      missions: new Map([[missionId, mission]]),
      unitCombatStates,
    },
    'local-device',
    0,
    {
      campaignId,
      units,
      pilots: units.map((unit, index) => ({
        ...rosterPilot(unit.pilotId, `Pilot ${index}`, unit.unitId),
        ...(unit.unitId === commandedUnit && { isCommander: true }),
      })),
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  );
  const access = createSoloCampaign(
    { ...envelope, body: { ...envelope.body, rngSeed: 4401 } },
    mode,
  );
  return { access, pilots };
}

const request = {
  missionId,
  scenarioId,
  forceId,
  rosterUnitIds: [...lance],
  terrain: TerrainPreset.Clear,
  radius: 8,
  turnLimit: 12,
};

/** The caller's outer write transaction, including its final preview. */
function inCaller<T>(work: () => T): T {
  return db().transaction(work).immediate();
}

function counts() {
  return {
    encounters: getEncounterService().getAllEncounters().length,
    forces: getForceRepository().getAllForces().length,
    pilots: getPilotRepository().list().length,
  };
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('persists a bound encounter for repeat designs and a pinned copy that previews in the caller transaction', () => {
    const { access, pilots } = setupCampaign(mode);
    const { selection, preview } = inCaller(() => {
      const selection = materializeSoloDeployment(access, request);
      return { selection, preview: previewSoloEncounter(access, selection) };
    });
    expect(selection).toEqual({
      missionId,
      scenarioId,
      forceId,
      encounterId: expect.any(String),
      rosterUnitIds: [...lance],
    });
    expect(preview.request).toMatchObject({ campaignId, selection });
    expect(readSoloScenario(db(), selection.encounterId)).toMatchObject({
      campaignId,
      contractId: missionId,
      scenarioId,
    });

    const encounter = getEncounterService().getEncounter(
      selection.encounterId,
    )!;
    expect(encounter).toMatchObject({
      name: 'Supply Raid',
      status: EncounterStatus.Ready,
      mapConfig: {
        radius: 8,
        terrain: TerrainPreset.Clear,
        playerDeploymentZone: 'south',
        opponentDeploymentZone: 'north',
      },
      victoryConditions: [
        { type: VictoryConditionType.DestroyAll },
        { type: VictoryConditionType.TurnLimit, turnLimit: 12 },
      ],
    });
    const forces = getForceRepository();
    const player = forces.getForceById(encounter.playerForce!.forceId)!;
    const opponent = forces.getForceById(encounter.opponentForce!.forceId)!;
    expect(player.forceType).toBe(ForceType.Lance);
    expect(
      player.assignments
        .filter((slot) => slot.unitId)
        .map(({ unitId, pilotId, rosterUnitId, campaignId: owner }) => ({
          unitId,
          pilotId,
          rosterUnitId,
          campaignId: owner,
        })),
    ).toEqual([
      {
        unitId: repeatRef,
        pilotId: pilots['unit-a'],
        rosterUnitId: 'unit-a',
        campaignId,
      },
      {
        unitId: repeatRef,
        pilotId: pilots['unit-b'],
        rosterUnitId: 'unit-b',
        campaignId,
      },
      {
        unitId: customRef,
        pilotId: pilots['unit-pinned'],
        rosterUnitId: 'unit-pinned',
        campaignId,
      },
    ]);

    const opposing = opponent.assignments.filter((slot) => slot.unitId);
    // The mission's enemy of the day, as strong as the units that go.
    const ratio =
      (opponent.stats.totalBV ?? 0) / (player.stats.totalBV ?? Infinity);
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.3);
    const campaignPilots = new Set(Object.values(pilots));
    for (const slot of opposing) {
      expect(slot.rosterUnitId).toBeUndefined();
      expect(slot.campaignId).toBeUndefined();
      expect(campaignPilots.has(slot.pilotId!)).toBe(false);
      expect(getPilotRepository().getById(slot.pilotId!)).toMatchObject({
        skills: { gunnery: 4, piloting: 5 },
      });
    }
    expect(new Set(opposing.map((slot) => slot.pilotId)).size).toBe(
      opposing.length,
    );
  });

  it('refuses a unit with a broken cockpit and says why', () => {
    const state = {
      ...createInitialCombatState({
        unitId: lance[0],
        armorPerLocation: { center_torso: 30 },
        structurePerLocation: { center_torso: 20, head: 3 },
      }),
      destroyedComponents: [
        {
          location: 'head',
          slot: 2,
          componentType: 'cockpit',
          name: 'Cockpit',
          destroyedAt: 'match-1',
        },
      ],
    };
    const { access } = setupCampaign(mode, 0, { [lance[0]]: state });
    expect(() =>
      inCaller(() => {
        const selection = materializeSoloDeployment(access, request);
        return previewSoloEncounter(access, selection);
      }),
    ).toThrow("The cockpit is broken. Repair it before this 'Mech goes out.");
  });

  it('stores the chosen minefields with the mission encounter', () => {
    const { access } = setupCampaign(mode);
    const selection = inCaller(() =>
      materializeSoloDeployment(access, {
        ...request,
        minefields: { count: 16, density: 10 },
      }),
    );
    expect(
      getEncounterService().getEncounter(selection.encounterId)!.mapConfig
        .minefields,
    ).toEqual({ count: 16, density: 10 });
  });

  it('stages a deployment with its board and origin, on the board size', () => {
    const { access } = setupCampaign(mode);
    const { board, origin } = savedValley();
    // The units do not fit a map of radius 2: the board's 17 is what counts.
    const selection = inCaller(() =>
      materializeSoloDeployment(access, {
        ...request,
        radius: 2,
        board,
        origin,
      }),
    );
    expect(
      getEncounterService().getEncounter(selection.encounterId)!.mapConfig,
    ).toMatchObject({ radius: 17, board, origin });
  });

  it('drops a board origin it cannot read and keeps the board', () => {
    const { access } = setupCampaign(mode);
    const { board } = savedValley();
    const selection = inCaller(() =>
      materializeSoloDeployment(access, {
        ...request,
        board,
        origin: { nonsense: true } as never,
      }),
    );
    const { mapConfig } = getEncounterService().getEncounter(
      selection.encounterId,
    )!;
    expect(mapConfig.board).toEqual(board);
    expect(mapConfig).not.toHaveProperty('origin');
  });

  it('stores the chosen mission in place of Destroy All', () => {
    const { access } = setupCampaign(mode);
    const mission = { kind: 'base', attacker: 'opponent' } as const;
    const selection = inCaller(() =>
      materializeSoloDeployment(access, { ...request, mission }),
    );
    expect(
      getEncounterService().getEncounter(selection.encounterId)!
        .victoryConditions,
    ).toEqual([
      { type: 'mission', mission },
      { type: 'turn_limit', turnLimit: request.turnLimit },
    ]);
  });

  it.each([
    ['the commander', 'unit-b', 1],
    ['the first pilot when the commander stays behind', 'unit-reserve', 0],
  ])('lets %s lead the deployed force', (_, commandedUnit, leader) => {
    const { access } = setupCampaign(mode, 0, {}, commandedUnit);
    const { encounterId } = inCaller(() =>
      materializeSoloDeployment(access, request),
    );
    const { playerForce } = getEncounterService().getEncounter(encounterId)!;
    const { assignments } = getForceRepository().getForceById(
      playerForce!.forceId,
    )!;
    expect(
      assignments.flatMap(({ position }, index) =>
        position === ForcePosition.Lead ? [index] : [],
      ),
    ).toEqual([leader]);
  });

  it('sizes the opponent to a subset of the force and previews that subset', () => {
    const { access } = setupCampaign(mode);
    const rosterUnitIds = ['unit-b', 'unit-pinned'];
    const { selection, preview } = inCaller(() => {
      const selection = materializeSoloDeployment(access, {
        ...request,
        rosterUnitIds,
      });
      return { selection, preview: previewSoloEncounter(access, selection) };
    });
    expect(selection.rosterUnitIds).toEqual(rosterUnitIds);
    expect(preview.request.selection).toEqual(selection);
    const encounter = getEncounterService().getEncounter(
      selection.encounterId,
    )!;
    const forces = getForceRepository();
    const assigned = (id: string) =>
      forces.getForceById(id)!.assignments.filter((slot) => slot.unitId);
    expect(
      assigned(encounter.playerForce!.forceId).map((slot) => slot.rosterUnitId),
    ).toEqual(rosterUnitIds);
    // Sized by Battle Value: at most two more units than the two that go.
    const opponents = assigned(encounter.opponentForce!.forceId);
    expect(opponents.length).toBeLessThanOrEqual(4);
    const worth = (id: string) => forces.getForceById(id)!.stats.totalBV ?? 0;
    const ratio =
      worth(encounter.opponentForce!.forceId) /
      worth(encounter.playerForce!.forceId);
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.3);
  });

  it('sends nobody who needs air into a vacuum', () => {
    const { access } = setupCampaign(mode);
    // The tables have to exist before the first rollback.
    counts();
    const met = (atmosphere: 'standard' | 'vacuum') => {
      let refs: string[] = [];
      // Rolled back, so that the same mission is deployed again.
      expect(() =>
        inCaller(() => {
          const { encounterId } = materializeSoloDeployment(access, {
            ...request,
            rosterUnitIds: ['unit-a'],
            conditions: battleConditions({ atmosphere }),
          });
          const { opponentForce } =
            getEncounterService().getEncounter(encounterId)!;
          refs = getForceRepository()
            .getForceById(opponentForce!.forceId)!
            .assignments.flatMap(({ unitId }) => unitId || []);
          throw new Error('roll back');
        }),
      ).toThrow('roll back');
      return refs;
    };
    const fights = opponentCanFight({ atmosphere: 'vacuum' })!;
    // The enemy of the mission changes with the year.
    const drawn = ['3026', '3032', '3038', '3044', '3050', '3056'].map(
      (year) => {
        saveProgress(access, (body) => ({
          ...body,
          currentDate: `${year}-01-01T00:00:00.000Z`,
        }));
        return { inAir: met('standard'), inVacuum: met('vacuum') };
      },
    );
    expect(drawn.flatMap(({ inAir }) => inAir).every(fights)).toBe(false);
    expect(drawn.every(({ inVacuum }) => inVacuum.length > 0)).toBe(true);
    expect(drawn.flatMap(({ inVacuum }) => inVacuum).every(fights)).toBe(true);
  });

  it('refuses a unit of the player that would die in the air there', () => {
    const tank = 'vehicles:manticore-heavy-tank';
    const { access } = setupCampaign(mode, 1, {}, undefined, tank);
    const rosterUnitIds = extraUnitIds(1);
    const deploy = (taint: 'tainted' | 'toxic') =>
      inCaller(() =>
        materializeSoloDeployment(access, {
          ...request,
          rosterUnitIds,
          conditions: { ...battleConditions({}), taint },
        }),
      );
    // This class carries the sentence to the player.
    expect(() => deploy('toxic')).toThrow(UnsupportedBattleUnitError);
    expect(() => deploy('toxic')).toThrow(
      /cannot fight in toxic air: it has no environmental sealing\.$/,
    );
    expect(deploy('tainted').rosterUnitIds).toEqual(rosterUnitIds);
  });

  it('fields a requested representative opponent at the same size', () => {
    const { access } = setupCampaign(mode);
    const selection = inCaller(() =>
      materializeSoloDeployment(access, {
        ...request,
        opponentRef: 'atlas-as7-d',
      }),
    );
    const encounter = getEncounterService().getEncounter(
      selection.encounterId,
    )!;
    const opponent = getForceRepository().getForceById(
      encounter.opponentForce!.forceId,
    )!;
    expect(
      opponent.assignments
        .filter((slot) => slot.unitId)
        .map((slot) => slot.unitId),
    ).toEqual(['atlas-as7-d', 'atlas-as7-d', 'atlas-as7-d']);
  });

  it.each<[string, (access: ISoloCampaignAccess) => unknown]>([
    [
      'a wrong owner credential',
      (access) =>
        materializeSoloDeployment(
          { ...access, credential: '0'.repeat(64) },
          request,
        ),
    ],
    [
      'a scenario outside the active mission',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          scenarioId: 'scenario-elsewhere',
        }),
    ],
    [
      'an unknown campaign force',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          forceId: 'ghost-lance',
        }),
    ],
    [
      'a unit from another force',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          rosterUnitIds: ['unit-a', 'unit-reserve'],
        }),
    ],
    [
      'an unknown roster unit',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          rosterUnitIds: ['unit-a', 'unit-missing'],
        }),
    ],
    [
      'a repeated selection',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          rosterUnitIds: ['unit-a', 'unit-a'],
        }),
    ],
    [
      'a unit whose pilot record is gone',
      (access) => {
        const pilot = getPilotRepository()
          .list()
          .find((entry) => entry.name === 'Mara')!;
        expect(getPilotRepository().delete(pilot.id).success).toBe(true);
        return materializeSoloDeployment(access, request);
      },
    ],
    [
      'an empty selection',
      (access) =>
        materializeSoloDeployment(access, { ...request, rosterUnitIds: [] }),
    ],
    [
      'an opponent outside the representative set',
      (access) =>
        materializeSoloDeployment(access, {
          ...request,
          opponentRef: repeatRef,
        }),
    ],
    [
      'an unsupported map radius',
      (access) => materializeSoloDeployment(access, { ...request, radius: 0 }),
    ],
    [
      'an unsupported turn limit',
      (access) =>
        materializeSoloDeployment(access, { ...request, turnLimit: 0 }),
    ],
  ])('refuses %s without writing anything', (_name, act) => {
    const { access } = setupCampaign(mode);
    const before = counts();
    expect(() => inCaller(() => act(access))).toThrow();
    expect(counts()).toEqual(before);
  });

  it('deploys a full battalion against a drawn enemy of its size', () => {
    const { access } = setupCampaign(mode, 33);
    const rosterUnitIds = [...lance, ...extraUnitIds(33)];
    const selection = inCaller(() =>
      materializeSoloDeployment(access, { ...request, rosterUnitIds }),
    );
    const encounter = getEncounterService().getEncounter(
      selection.encounterId,
    )!;
    const forces = getForceRepository();
    const player = forces.getForceById(encounter.playerForce!.forceId)!;
    const opponent = forces.getForceById(encounter.opponentForce!.forceId)!;
    expect(player.forceType).toBe(ForceType.Battalion);
    expect(
      player.assignments
        .filter((slot) => slot.unitId)
        .map((slot) => slot.rosterUnitId),
    ).toEqual(rosterUnitIds);
    expect(opponent.forceType).toBe(ForceType.Battalion);
    // Never more than the largest formation holds.
    expect(opponent.assignments.filter((slot) => slot.unitId)).toHaveLength(36);
  });

  it('refuses more units than the largest formation holds and says how to fix it, without writing anything', () => {
    const { access } = setupCampaign(mode, 34);
    const before = counts();
    expect(() =>
      inCaller(() =>
        materializeSoloDeployment(access, {
          ...request,
          rosterUnitIds: [...lance, ...extraUnitIds(34)],
        }),
      ),
    ).toThrow('Too many units for one formation. Choose at most 36 units.');
    expect(counts()).toEqual(before);
  });

  it('refuses a selection the launch cannot place on a small map and says how to fix it, without writing anything', () => {
    const { access } = setupCampaign(mode);
    const before = counts();
    expect(() =>
      inCaller(() =>
        materializeSoloDeployment(access, { ...request, radius: 1 }),
      ),
    ).toThrow(
      'Force does not fit its deployment zone. To deploy, choose at most 2 units or set the map radius to at least 2 hexes.',
    );
    expect(counts()).toEqual(before);
  });

  it.each([
    [1, ['unit-a', 'unit-b']],
    [2, [...lance]],
  ])('accepts a selection that fills a radius %i map', (radius, ids) => {
    const { access } = setupCampaign(mode);
    const selection = inCaller(() =>
      materializeSoloDeployment(access, {
        ...request,
        radius,
        rosterUnitIds: ids,
      }),
    );
    expect(selection.rosterUnitIds).toEqual(ids);
  });

  it('refuses to run outside a caller transaction', () => {
    const { access } = setupCampaign(mode);
    const before = counts();
    expect(() => materializeSoloDeployment(access, request)).toThrow(
      'Solo deployment requires the caller transaction',
    );
    expect(counts()).toEqual(before);
  });

  it('rolls back every row when the caller fails after materializing', () => {
    const { access } = setupCampaign(mode);
    const before = counts();
    let encounterId = '';
    expect(() =>
      inCaller(() => {
        encounterId = materializeSoloDeployment(access, request).encounterId;
        expect(counts()).toEqual({
          encounters: before.encounters + 1,
          forces: before.forces + 2,
          // One each for the drawn enemy, however many that is.
          pilots: expect.any(Number),
        });
        expect(counts().pilots).toBeGreaterThan(before.pilots);
        throw new Error('final preview refused');
      }),
    ).toThrow('final preview refused');
    expect(counts()).toEqual(before);
    expect(encounterId).not.toBe('');
    expect(readSoloScenario(db(), encounterId)).toBeUndefined();
  });

  it('rolls back earlier writes when configuring the encounter fails', () => {
    const { access } = setupCampaign(mode);
    const before = counts();
    const update = jest
      .spyOn(getEncounterService(), 'updateEncounter')
      .mockReturnValue({ success: false, error: 'storage refused' });
    try {
      expect(() =>
        inCaller(() => materializeSoloDeployment(access, request)),
      ).toThrow('storage refused');
    } finally {
      update.mockRestore();
    }
    expect(counts()).toEqual(before);
  });
});
