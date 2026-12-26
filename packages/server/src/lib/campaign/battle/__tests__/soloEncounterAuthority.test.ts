import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import { readSoloRules } from '@/lib/campaign/authority/soloCampaign';
import { resolveUnitMaxState } from '@/lib/campaign/maxState/unitMaxStateResolver';
import campaignRoute from '@/pages/api/campaigns/[id]';
import encountersRoute from '@/pages/api/encounters/index';
import {
  readCampaign,
  saveCampaign,
  deleteCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { stripedGround } from '@/utils/gameplay/__tests__/stripedGround.test-helpers';
import { isInBounds } from '@/utils/gameplay/hexGrid';
import { presetGround } from '@/utils/gameplay/presetGround';
import {
  createEncounterGrid,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';

import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import { createSoloScenarioEncounter } from '../soloScenario';
import {
  defaults,
  nondefault,
  restart,
  setupSolo,
  withSoloDatabase,
} from './soloFixture';

jest.mock('@/utils/gameplay/presetGround', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/presetGround')
  >('@/utils/gameplay/presetGround');
  return { presetGround: jest.fn(actual.presetGround) };
});

withSoloDatabase();
const database = () => getSQLiteService().getDatabase();

it('requires a trusted scenario association even when an ordinary save puts the encounter ID on the mission', () => {
  const { access, selection } = setupSolo('snapshot');
  const service = getEncounterService();
  const clone = service.cloneEncounter(selection.encounterId, 'Unbound clone');
  if (!clone.id) throw new Error(clone.error);
  const encounterId = clone.id;
  const source = readCampaign(access.campaignId);
  if (source.kind !== 'ok') throw new Error('Missing campaign');
  const { record } = source;
  const missions = record.body.missions.map(
    ([id, mission]) =>
      [
        id,
        { ...mission, scenarioIds: [...mission.scenarioIds, encounterId] },
      ] as const,
  );
  expect(
    saveCampaign(
      { ...record, body: { ...record.body, missions } },
      record.version,
    ).kind,
  ).toBe('ok');
  expect(service.getEncounter(encounterId)?.status).toBe(EncounterStatus.Ready);
  expect(() =>
    previewSoloEncounter(access, {
      ...selection,
      encounterId,
      scenarioId: encounterId,
    }),
  ).toThrow(/campaign scenario/);
  expect(previewSoloEncounter(access, selection).request.selection).toEqual(
    selection,
  );
});

it('tells the encounter list which battles Solo operations fight, and not of a copy', async () => {
  const { selection } = setupSolo('snapshot');
  const copy = getEncounterService().cloneEncounter(
    selection.encounterId,
    'Copy',
  );
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>();
  await encountersRoute(req, res);
  const { encounters: listed } = res._getJSONData() as {
    encounters: { id: string; soloOperation?: boolean }[];
  };
  const flagOf = (id?: string) =>
    listed.find((encounter) => encounter.id === id);
  expect(flagOf(selection.encounterId)).toMatchObject({ soloOperation: true });
  expect(flagOf(copy.id)).toBeDefined();
  expect(flagOf(copy.id)).not.toHaveProperty('soloOperation');
});

it('creates no encounter for an unverified owner, an unrelated scenario or a failed binding', () => {
  const { access, selection } = setupSolo('journal');
  const count = () =>
    database().prepare('SELECT count(*) AS n FROM encounters').get();
  const before = count();
  const draft = {
    missionId: selection.missionId,
    scenarioId: 'scenario-B',
    name: 'Return',
  };
  expect(() =>
    createSoloScenarioEncounter(
      { ...access, credential: '0'.repeat(64) },
      draft,
    ),
  ).toThrow(/owner/i);
  expect(() =>
    createSoloScenarioEncounter(access, { ...draft, scenarioId: 'scenario-C' }),
  ).toThrow(/mission/i);
  database().exec(
    "CREATE TRIGGER refuse_source BEFORE INSERT ON solo_encounter_sources BEGIN SELECT RAISE(ABORT,'binding failed'); END",
  );
  expect(() => createSoloScenarioEncounter(access, draft)).toThrow(
    /binding failed/,
  );
  expect(count()).toEqual(before);
});

it('binds an encounter to its actual scenario even when another scenario belongs to the same mission', () => {
  const { access, selection, newEncounter } = setupSolo('journal');
  const other = newEncounter('scenario-B');
  restart();
  expect(previewSoloEncounter(access, other).request.selection).toEqual(other);
  expect(() =>
    previewSoloEncounter(access, {
      ...selection,
      scenarioId: other.scenarioId,
    }),
  ).toThrow(/another campaign scenario/);
  expect(() =>
    previewSoloEncounter(access, {
      ...other,
      scenarioId: selection.scenarioId,
    }),
  ).toThrow(/another campaign scenario/);
});

it('allows only one racing launch for the same campaign unit and releases it on completion', async () => {
  const { access, selection, newEncounter } = setupSolo('journal');
  const other = newEncounter('scenario-B');
  const launches = [selection, other].map((entry, i) => ({
    ...previewSoloEncounter(access, entry).request,
    launchId: 'race-' + i,
  }));
  const results = await Promise.allSettled(
    launches.map((request) => launchSoloEncounter(access, request)),
  );
  const accepted = results.findIndex((result) => result.status === 'fulfilled');
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  const pending = launches[1 - accepted];
  expect(results[1 - accepted]).toMatchObject({
    status: 'rejected',
    reason: expect.objectContaining({
      message: expect.stringMatching(/already deployed/i),
    }),
  });
  restart();
  expect(() => previewSoloEncounter(access, pending.selection)).toThrow(
    /already deployed/i,
  );
  const { session } = await launchSoloEncounter(access, launches[accepted]);
  commitSoloAction(access, session.id, session.events.length, {
    kind: 'Concede',
    side: 'player',
  });
  const next = await launchSoloEncounter(access, pending);
  expect(next.session.config.scenarioId).toBe(pending.selection.scenarioId);
});

it('keeps the campaign and credentials while its battle is active', async () => {
  const { access, selection } = setupSolo('snapshot');
  const start = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'delete',
  });
  expect(deleteCampaign(access.campaignId)).toMatchObject({
    kind: 'blocked',
    reason: 'active-solo-battle',
  });
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'DELETE',
    query: { id: access.campaignId },
  });
  await campaignRoute(req, res);
  expect(res._getStatusCode()).toBe(409);
  expect(res._getJSONData()).toMatchObject({
    kind: 'blocked',
    reason: 'active-solo-battle',
  });
  restart();
  expect(loadSoloBattle(access, start.session.id)).toEqual(start);
  commitSoloAction(access, start.session.id, start.session.events.length, {
    kind: 'Concede',
    side: 'player',
  });
  expect(deleteCampaign(access.campaignId)).toEqual({ kind: 'ok' });
  expect(() => loadSoloBattle(access, start.session.id)).toThrow(/owner/);
});

it('requires the stored terminal event even when completion goes directly to the repository', async () => {
  const { access, selection } = setupSolo('snapshot');
  const { session } = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'incomplete',
  });
  const result = getEncounterRepository().completeEncounter(
    selection.encounterId,
    session.id,
    session.events,
  );
  expect(result.success).toBe(false);
  expect(loadSoloBattle(access, session.id).session).toEqual(session);
});

it('isolates simultaneous campaigns with the same roster, scenario and launch keys', async () => {
  const one = setupSolo('snapshot', 'company-one');
  const two = setupSolo('journal', 'company-two');
  executeSoloCampaignCommand(two.access, {
    kind: 'SetHouseRules',
    selection: defaults,
    expected: readSoloRules(two.access).head,
    commandId: 'reset',
  });
  const [first, second] = await Promise.all(
    [one, two].map(({ access, selection }) =>
      launchSoloEncounter(access, {
        ...previewSoloEncounter(access, selection).request,
        launchId: 'same',
      }),
    ),
  );
  restart();
  const preserved = [first, second].map(({ session }, i) => {
    const { access, pilotId } = i === 0 ? one : two;
    const restored = loadSoloBattle(access, session.id);
    expect(restored.session.units[0].pilotRef).toBe(pilotId);
    expect(restored.session.config.campaignId).toBe(access.campaignId);
    return restored.session.currentState.rangedRules?.rangedPenaltyPerWound;
  });
  expect(preserved).toEqual([0, 1]);
  expect(() => loadSoloBattle(one.access, second.session.id)).toThrow(
    /unavailable/,
  );
  expect(() => loadSoloBattle(two.access, first.session.id)).toThrow(
    /unavailable/,
  );
});

it('retains the accepted launch after both force records are removed and the match completes', async () => {
  const { access, selection, playerForceId, opponentForceId } =
    setupSolo('snapshot');
  const request = {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'preserve',
  };
  const started = await launchSoloEncounter(access, request);
  for (const forceId of [playerForceId, opponentForceId]) {
    expect(getForceRepository().deleteForce(forceId).success).toBe(true);
  }
  restart();
  const restored = loadSoloBattle(access, started.session.id);
  expect(restored).toEqual(started);
  const end = commitSoloAction(
    access,
    restored.session.id,
    restored.session.events.length,
    { kind: 'Concede', side: 'player' },
  );
  expect(await launchSoloEncounter(access, request)).toEqual(end);
  expect(
    getEncounterService().deleteEncounter(selection.encounterId).success,
  ).toBe(true);
  expect(loadSoloBattle(access, started.session.id)).toEqual(end);
  expect(await launchSoloEncounter(access, request)).toEqual(end);
});

it('deploys both opponents inside a small duel map and preserves the same positions across a restart', async () => {
  const { access, selection } = setupSolo('snapshot');
  const service = getEncounterService();
  const { mapConfig } = service.getEncounter(selection.encounterId)!;
  service.updateEncounter(selection.encounterId, {
    mapConfig: { ...mapConfig, radius: 5 },
  });
  const { request } = previewSoloEncounter(access, selection);
  const { session } = await launchSoloEncounter(access, {
    ...request,
    launchId: 'duel',
  });
  const board = createRecoveredGridFromSession(session);
  const units = Object.values(session.currentState.units);
  expect(units.map((unit) => isInBounds(board, unit.position))).toEqual([
    true,
    true,
  ]);
  expect(units[0].position).not.toEqual(units[1].position);
  restart();
  expect(loadSoloBattle(access, session.id).session.currentState.units).toEqual(
    session.currentState.units,
  );
});

it('keeps the map a battle opened with when the ready-made terrain is drawn anew', async () => {
  const { access, selection } = setupSolo('snapshot');
  const service = getEncounterService();
  const { mapConfig } = service.getEncounter(selection.encounterId)!;
  const ground = {
    radius: 5,
    terrain: TerrainPreset.HeavyWoods,
    mapNumber: 7,
  };
  service.updateEncounter(selection.encounterId, {
    mapConfig: { ...mapConfig, ...ground },
  });
  jest.mocked(presetGround).mockImplementation(stripedGround);
  const old = createEncounterGrid(ground).hexes;
  const { request } = previewSoloEncounter(access, selection);
  const { session } = await launchSoloEncounter(access, {
    ...request,
    launchId: 'old-map',
  });
  jest
    .mocked(presetGround)
    .mockImplementation(
      jest.requireActual<typeof import('@/utils/gameplay/presetGround')>(
        '@/utils/gameplay/presetGround',
      ).presetGround,
    );
  expect(createEncounterGrid(ground).hexes).not.toEqual(old);

  restart();
  const battle = loadSoloBattle(access, session.id);
  expect(createRecoveredGridFromSession(battle.session).hexes).toEqual(old);
});

it.each(['snapshot', 'journal'] as const)(
  'deploys an unfought %s unit from its assignment with a wounded pilot and full individual bins',
  async (mode) => {
    const { access, selection, pilotId } = setupSolo(
      mode,
      'first-battle',
      'catapult-cplt-c1',
      'unfought',
    );
    const source = readCampaign(access.campaignId);
    if (source.kind !== 'ok') throw new Error('Missing campaign');
    expect(source.record.body.unitCombatStates).toEqual({});
    const { request } = previewSoloEncounter(access, selection);
    const { session, deployment } = await launchSoloEncounter(access, {
      ...request,
      launchId: 'first',
    });
    const [assigned] = deployment.playerAdapted;
    const player = session.units.find((unit) => unit.id === assigned.id)!;
    expect(player.pilotRef).toBe(pilotId);
    expect(assigned.armor.head).toBeGreaterThan(5);
    expect(assigned.structure.center_torso).toBeGreaterThan(0);
    const ammo = {
      'left_torso-3-ammo-lrm-15': 8,
      'right_torso-3-ammo-lrm-15': 8,
    };
    const condition = {
      armor: assigned.armor,
      structure: assigned.structure,
      heat: 0,
      pilotWounds: 2,
    };
    expect(player.campaignCondition).toEqual({ ...condition, ammo });
    restart();
    const restored = loadSoloBattle(access, session.id);
    expect(restored.session.events).toEqual(session.events);
    const live = restored.session.currentState.units[player.id];
    expect(live).toMatchObject(condition);
    expect(
      Object.fromEntries(
        Object.entries(live.ammoState!).map(([id, bin]) => [
          id,
          bin.remainingRounds,
        ]),
      ),
    ).toEqual(ammo);
    expect(readCampaign(access.campaignId)).toEqual(source);
  },
);

it('rejects a first deployment when damage arrives after journal preview', async () => {
  const { access, selection, unitId } = setupSolo(
    'journal',
    'ready-to-damaged',
    'awesome-aws-8q',
    'unfought',
  );
  const source = readCampaign(access.campaignId);
  if (source.kind !== 'ok') throw new Error('Missing campaign');
  const { record } = source;
  const { request } = previewSoloEncounter(access, selection);
  const pending = launchSoloEncounter(access, {
    ...request,
    launchId: 'delayed',
  });
  const state = createInitialCombatState({
    unitId,
    armorPerLocation: { head: 5 },
    structurePerLocation: { head: 3 },
  });
  expect(
    saveCampaign(
      {
        ...record,
        body: { ...record.body, unitCombatStates: { [unitId]: state } },
      },
      record.version,
    ).kind,
  ).toBe('ok');
  await expect(pending).rejects.toThrow(/roster/i);
  expect(
    getEncounterService().getEncounter(selection.encounterId)?.status,
  ).toBe(EncounterStatus.Ready);
});

it('uses one maximum per mounted bin, retains an empty bin and restores its partially used partner', async () => {
  const unitRef = 'catapult-cplt-c1';
  const left = 'left_torso-3-ammo-lrm-15';
  const right = 'right_torso-3-ammo-lrm-15';
  const adapter = jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation(async (id) =>
      getNodeCanonicalUnitService().getByIdSync(id),
    );
  try {
    const maximum = await resolveUnitMaxState({
      unitId: 'physical-01',
      unitRef,
      unitSource: 'canonical',
    });
    expect(maximum?.maxAmmoPerBin).toEqual({ [left]: 8, [right]: 8 });
  } finally {
    adapter.mockRestore();
  }
  const { access, selection } = setupSolo(
    'journal',
    'catapult-campaign',
    unitRef,
    { [left]: 0, [right]: 3 },
  );
  const { request } = previewSoloEncounter(access, selection);
  const { session } = await launchSoloEncounter(access, {
    ...request,
    launchId: 'catapult-mission',
  });
  const player = session.units.find((unit) => unit.side === GameSide.Player)!;
  restart();
  const restored = loadSoloBattle(access, session.id);
  expect(
    restored.session.currentState.units[player.id].ammoState,
  ).toMatchObject({
    [left]: { maxRounds: 8, remainingRounds: 0 },
    [right]: { maxRounds: 8, remainingRounds: 3 },
  });
});

it.each(['snapshot', 'journal'] as const)(
  'keeps actual selection revisions and head when a %s override normalizes to the existing value',
  (mode) => {
    const { access } = setupSolo(mode);
    const before = readSoloRules(access);
    const command = {
      kind: 'SetHouseRules',
      commandId: 'normalize',
      expected: before.head,
      selection: {
        ...nondefault,
        overrides: { ...nondefault.overrides, hullDownCover: 'replace' },
      },
    };
    const receipt = executeSoloCampaignCommand(access, command);
    expect(receipt).toEqual({
      campaignId: access.campaignId,
      commandId: 'normalize',
      head: before.head,
      selection: before.rules.selection,
    });
    expect(readSoloRules(access)).toEqual(before);
    executeSoloCampaignCommand(access, {
      ...command,
      commandId: 'change',
      expected: receipt.head,
      selection: defaults,
    });
    expect(executeSoloCampaignCommand(access, command)).toEqual(receipt);
    expect(() =>
      executeSoloCampaignCommand(access, { ...command, selection: defaults }),
    ).toThrow(/reused/);
  },
);

it('returns the refreshed values and digest on a rules race, rejects revised pilot evidence, and rechecks shared history at commit', async () => {
  const { access, selection, pilotId } = setupSolo('journal');
  const reviewed = previewSoloEncounter(access, selection);
  executeSoloCampaignCommand(access, {
    kind: 'SetHouseRules',
    selection: defaults,
    commandId: 'reset',
    expected: reviewed.request.expected,
  });
  const current = previewSoloEncounter(access, selection);
  const request = { ...current.request, launchId: 'test' };
  await expect(
    launchSoloEncounter(access, { ...reviewed.request, launchId: 'test' }),
  ).rejects.toMatchObject({ rules: current.rules, head: request.expected });
  const changing = launchSoloEncounter(access, request);
  expect(
    getPilotRepository().update(pilotId, {
      skills: { gunnery: 0, piloting: 3 },
    }).success,
  ).toBe(true);
  await expect(changing).rejects.toThrow(/roster/i);
  const after = previewSoloEncounter(access, selection);
  expect(after.request.rosterDigest).not.toBe(current.request.rosterDigest);
  const shared = launchSoloEncounter(access, {
    ...after.request,
    launchId: 'test',
  });
  database()
    .prepare(
      "INSERT INTO campaign_session_participant VALUES (?, 'session-1','owner','gm','yesterday','today')",
    )
    .run(access.campaignId);
  await expect(shared).rejects.toThrow(/shared/i);
  expect(
    getEncounterService().getEncounter(selection.encounterId)?.status,
  ).toBe(EncounterStatus.Ready);
});

it('checks access before looking up receipts, and never resolves the latest draft to recover an accepted snapshot match', async () => {
  const { access, selection, newEncounter } = setupSolo('snapshot');
  const request = {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'original',
  };
  const battle = await launchSoloEncounter(access, request);
  database()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.houseRules.baseVersion',999) WHERE id=?",
    )
    .run(access.campaignId);
  expect(() => previewSoloEncounter(access, newEncounter())).toThrow();
  expect(await launchSoloEncounter(access, request)).toEqual(battle);
  expect(loadSoloBattle(access, battle.session.id)).toEqual(battle);
  const credentials = { ...access, credential: '9'.repeat(64) };
  await expect(
    launchSoloEncounter(credentials, {
      ...request,
      rosterDigest: '0'.repeat(64),
    }),
  ).rejects.toThrow(/owner/i);
  database()
    .prepare(
      'UPDATE solo_campaign_owners SET credential_hash=NULL WHERE campaign_id=?',
    )
    .run(access.campaignId);
  await expect(launchSoloEncounter(access, request)).rejects.toThrow(/owner/i);
  expect(() =>
    commitSoloAction(access, battle.session.id, 2, { kind: 'AdvancePhase' }),
  ).toThrow(/owner/i);
});

it('refuses foreign force, mission, scenario and malformed encounter settings before deployment', () => {
  const { access, selection } = setupSolo('snapshot');
  for (const patch of [
    { forceId: 'other' },
    { missionId: 'other' },
    { scenarioId: 'other' },
    { encounterId: 'other' },
    { houseRules: nondefault },
  ]) {
    expect(() =>
      previewSoloEncounter(access, { ...selection, ...patch }),
    ).toThrow();
  }
  const service = getEncounterService();
  const mapConfig = {
    radius: -1,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  } as const;
  service.updateEncounter(selection.encounterId, { mapConfig });
  expect(() => previewSoloEncounter(access, selection)).toThrow(/radius/i);
});

it('validates persisted seed, terrain, limits and supported victory conditions before allocating a grid', () => {
  const { access, selection } = setupSolo('snapshot');
  const service = getEncounterService();
  const encounter = service.getEncounter(selection.encounterId)!;
  const { mapConfig, victoryConditions } = encounter;
  for (const [patch, reason] of [
    [{ mapConfig: { ...mapConfig, radius: 1.5 } }, /radius/i],
    [{ mapConfig: { ...mapConfig, radius: 51 } }, /radius/i],
    [
      { mapConfig: { ...mapConfig, terrain: 'unknown' as TerrainPreset } },
      /terrain/i,
    ],
    [
      { mapConfig: { ...mapConfig, playerDeploymentZone: 'north' } },
      /deployment/i,
    ],
    [
      {
        victoryConditions: [
          { type: VictoryConditionType.TurnLimit, turnLimit: 201 },
        ],
      },
      /turn/i,
    ],
    [
      {
        victoryConditions: [
          ...victoryConditions,
          { type: VictoryConditionType.TurnLimit, turnLimit: 2 },
        ],
      },
      /duplicate/i,
    ],
    [
      {
        victoryConditions: [
          { type: 'unknown' as VictoryConditionType.DestroyAll },
        ],
      },
      /unsupported/i,
    ],
  ] as const) {
    expect(
      service.updateEncounter(encounter.id, {
        mapConfig,
        victoryConditions,
        ...patch,
      }).success,
    ).toBe(true);
    expect(() => previewSoloEncounter(access, selection)).toThrow(reason);
  }
  service.updateEncounter(encounter.id, {
    victoryConditions: [
      { type: VictoryConditionType.Cripple, threshold: 40 },
      { type: VictoryConditionType.TurnLimit, turnLimit: 10 },
    ],
  });
  expect(() => previewSoloEncounter(access, selection)).not.toThrow();
  service.updateEncounter(encounter.id, { mapConfig, victoryConditions });
  database()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.rngSeed','2197') WHERE id=?",
    )
    .run(access.campaignId);
  expect(() => previewSoloEncounter(access, selection)).toThrow(/seed/i);
});
