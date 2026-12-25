/**
 * A damaged unit enters a hosted co-op mission as its campaign record says,
 * and the finished mission reports what is left of it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  getNodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { readCoopMissionOutcome } from '../coopMissionOutcome';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { buildHostSession } from '../ServerMatchHostBootstrap';

const AT = '2026-12-14T00:00:00.000Z';

const meta: IMatchMeta = {
  matchId: 'coop-mission',
  hostPlayerId: 'pid_host',
  playerIds: ['pid_host'],
  sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
  status: 'active',
  createdAt: AT,
  updatedAt: AT,
  config: {
    mapRadius: 6,
    turnLimit: 10,
    fogOfWar: false,
    optionalRules: [],
    houseRules: {
      baseId: 'mekstation',
      baseVersion: 1,
      sourceRevision: 3,
      values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
    },
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
  },
  unitBootstrap: [
    { unitId: 'roster-1', unitRef: 'atlas-as7-d', side: 'player' },
    { unitId: 'enemy-1', unitRef: 'atlas-as7-d', side: 'opponent' },
  ],
  coopMission: {
    campaignId: 'campaign-1',
    sessionId: 'session-1',
    missionId: 'mission-1',
    acceptedHead: { branchId: 'root', revision: 1, effectiveGeneration: 1 },
    requestFingerprint: 'f'.repeat(64),
  },
};

const state: IUnitCombatState = createInitialCombatState({
  unitId: 'roster-1',
  armorPerLocation: { center_torso: 11, left_arm: 0 },
  structurePerLocation: { center_torso: 31, left_arm: 0 },
});

const originalFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const { pathname } = new URL(String(input), 'http://localhost');
    const body: unknown = JSON.parse(
      readFileSync(
        path.join(process.cwd(), 'public', decodeURIComponent(pathname)),
        'utf8',
      ),
    );
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as typeof fetch;
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function openMission() {
  const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
    unitRecords: new Map([
      [
        'roster-1',
        { name: 'Atlas', state, pilotWounds: 1, pilotId: 'pilot-9' },
      ],
    ]),
  });
  return buildHostSession(bootstrap).session;
}

it('opens the battle with the recorded condition and pilot', async () => {
  const session = (await openMission()).getSession();
  expect(session.units.find(({ id }) => id === 'roster-1')).toMatchObject({
    pilotRef: 'pilot-9',
    campaignCondition: { pilotWounds: 1, destroyedLocations: ['left_arm'] },
  });
  expect(session.currentState.units['roster-1']).toMatchObject({
    armor: { center_torso: 11, left_arm: 0 },
    destroyedLocations: ['left_arm'],
    pilotWounds: 1,
  });
  expect(session.units.find(({ id }) => id === 'enemy-1')).not.toHaveProperty(
    'campaignCondition',
  );
});

it("lets the campaign's commander lead the side, else its first unit", async () => {
  const abilities = ['atow_combat_sense'];
  const leaders = async (commander?: string) => {
    const { gameUnits } = await buildMatchHostBootstrapFromMeta(
      {
        ...meta,
        unitBootstrap: ['roster-1', 'roster-2', 'enemy-1'].map((unitId) => ({
          unitId,
          unitRef: 'atlas-as7-d',
          side: unitId === 'enemy-1' ? 'opponent' : 'player',
          abilities,
        })),
      },
      {
        unitRecords: new Map(
          ['roster-1', 'roster-2'].map((id) => [
            id,
            {
              name: 'Atlas',
              state,
              pilotWounds: 0,
              isCommander: id === commander,
            },
          ]),
        ),
      },
    );
    return gameUnits
      .filter((unit) => unit.commandsForce)
      .map((unit) => unit.id);
  };
  expect(await leaders('roster-2')).toEqual(['roster-2', 'enemy-1']);
  expect(await leaders()).toEqual(['roster-1', 'enemy-1']);
});

it('reports a finished mission, the same each time, and nothing before', async () => {
  const session = await openMission();
  session.concede(GameSide.Player);
  const store = new InMemoryMatchStore();
  await store.createMatch(meta);
  for (const event of session.getSession().events)
    await store.appendEvent(meta.matchId, event);
  expect(await readCoopMissionOutcome(store, meta)).toBeUndefined();

  const finished: IMatchMeta = { ...meta, status: 'completed' };
  const outcome = await readCoopMissionOutcome(store, finished);
  expect(outcome).toMatchObject({
    matchId: meta.matchId,
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
  });
  expect(
    outcome?.unitDeltas.find(({ unitId }) => unitId === 'roster-1'),
  ).toMatchObject({
    armorRemaining: { center_torso: 11, left_arm: 0 },
    openingCondition: { armor: { center_torso: 11, left_arm: 0 } },
  });
  // Salvage values the enemy from this; the day has no catalog to read.
  const atlas = unitNewPrice(
    getNodeCanonicalUnitService().getByIdSync('atlas-as7-d'),
  );
  expect(atlas?.cBills).toBeGreaterThan(0);
  expect(outcome?.opponentNewPrices).toEqual({ 'atlas-as7-d': atlas });
  expect(await readCoopMissionOutcome(store, finished)).toEqual(outcome);
  expect(
    await readCoopMissionOutcome(store, {
      ...finished,
      coopMission: undefined,
    }),
  ).toBeUndefined();
});
