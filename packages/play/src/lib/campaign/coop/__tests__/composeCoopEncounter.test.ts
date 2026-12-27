/**
 * Tests for `composeCoopEncounter` — two-force composition (CO2,
 * tasks 2.4, 3.4).
 *
 * Covers: both deploying rosters join the shared side, each seat tagged with
 * its player; a unit two deployers share is refused, a repeat from a
 * non-deploying player is ignored; empty and duplicate-player lists refused.
 */

import type { IEncounter } from '@/types/encounter';

import { EncounterStatus, TerrainPreset } from '@/types/encounter';

import { composeCoopEncounter } from '../composeCoopEncounter';
import { makeForce } from './coopForce.test-helpers';

const AT = '2026-05-19T00:00:00.000Z';

const BASE_ENCOUNTER: IEncounter = {
  id: 'enc-coop-1',
  name: 'Co-op Standup',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [],
  optionalRules: [],
  createdAt: '2026-05-19T00:00:00.000Z',
  updatedAt: '2026-05-19T00:00:00.000Z',
  campaignMeta: {
    campaignId: 'campaign-1',
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
  },
};

describe('composeCoopEncounter - the same unit twice', () => {
  it('refuses a launch where two players contribute the same unit', () => {
    // A co-op campaign has ONE shared roster, so both players pick from
    // the same units. Nothing stopped them picking the same lance, and
    // the composition then produced two seats for one unit id with two
    // DIFFERENT owners - a unit on the map twice, and an ownership
    // question with two answers.
    const result = composeCoopEncounter(BASE_ENCOUNTER, [
      {
        playerId: 'host',
        role: 'host',
        force: makeForce('force-a', ['mech-1', 'mech-2'], AT),
        participation: 'deploy',
      },
      {
        playerId: 'guest',
        role: 'guest',
        force: makeForce('force-b', ['mech-2', 'mech-3'], AT),
        participation: 'deploy',
      },
    ]);

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toBe('duplicate-unit');
  });

  it('ignores a repeat carried by a NON-deploying contribution', () => {
    // A command-HQ player contributes no units to the map, so their
    // force overlapping the deployer's is not a double-deployment and
    // must not block the launch.
    const result = composeCoopEncounter(BASE_ENCOUNTER, [
      {
        playerId: 'host',
        role: 'host',
        force: makeForce('force-a', ['mech-1', 'mech-2'], AT),
        participation: 'deploy',
      },
      {
        playerId: 'guest',
        role: 'guest',
        force: makeForce('force-a', ['mech-1', 'mech-2'], AT),
        participation: 'command-hq',
      },
    ]);

    expect(result.ok).toBe(true);
  });
});

describe('composeCoopEncounter — both forces deploying', () => {
  it('puts both players units on the shared side', () => {
    const result = composeCoopEncounter(BASE_ENCOUNTER, [
      {
        playerId: 'host',
        role: 'host',
        force: makeForce('force-host', ['u-h1', 'u-h2'], AT),
        participation: 'deploy',
      },
      {
        playerId: 'guest',
        role: 'guest',
        force: makeForce('force-guest', ['u-g1'], AT),
        participation: 'deploy',
      },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const seatUnits = result.composition.coopSeats.map((s) => s.unitId);
    expect(seatUnits).toEqual(['u-h1', 'u-h2', 'u-g1']);
  });

  it('tags each seat with its owning player', () => {
    const result = composeCoopEncounter(BASE_ENCOUNTER, [
      {
        playerId: 'host',
        role: 'host',
        force: makeForce('force-host', ['u-h1'], AT),
        participation: 'deploy',
      },
      {
        playerId: 'guest',
        role: 'guest',
        force: makeForce('force-guest', ['u-g1'], AT),
        participation: 'deploy',
      },
    ]);
    if (!result.ok) throw new Error('expected ok');
    const hostSeat = result.composition.coopSeats.find(
      (s) => s.unitId === 'u-h1',
    );
    const guestSeat = result.composition.coopSeats.find(
      (s) => s.unitId === 'u-g1',
    );
    expect(hostSeat?.ownerPlayerId).toBe('host');
    expect(guestSeat?.ownerPlayerId).toBe('guest');
  });
});

describe('composeCoopEncounter — participation choice', () => {
  it('rejects an empty contribution list', () => {
    const result = composeCoopEncounter(BASE_ENCOUNTER, []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('no-contributions');
  });

  it('rejects a duplicate player contribution', () => {
    const result = composeCoopEncounter(BASE_ENCOUNTER, [
      {
        playerId: 'host',
        role: 'host',
        force: makeForce('f1', ['u1'], AT),
        participation: 'deploy',
      },
      {
        playerId: 'host',
        role: 'guest',
        force: makeForce('f2', ['u2'], AT),
        participation: 'deploy',
      },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('duplicate-player');
  });
});
