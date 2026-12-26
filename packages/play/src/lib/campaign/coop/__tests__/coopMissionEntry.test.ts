/**
 * A launched co-op mission's encounter page binds to the hosted match only
 * through the server's own metadata for that public match id. The URL's
 * campaign and mission are expectations it checks, never the source of a
 * seat or a side.
 */
import {
  resolveCoopMissionEntry,
  type ICoopMissionExpectation,
} from '@/lib/campaign/coop/coopMissionEntry';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

const MATCH_ID = `coop-${'ab'.repeat(32)}`;

const EXPECTED: ICoopMissionExpectation = {
  matchId: MATCH_ID,
  campaignId: 'campaign-1',
  missionId: 'mission-1',
  sessionId: 'session-1',
  playerId: 'pid_guest',
};

function meta(overrides: Record<string, unknown> = {}): unknown {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'player' },
    ],
    status: 'active',
    config: { encounterId: 'enc-1' },
    coopMission: {
      campaignId: 'campaign-1',
      sessionId: 'session-1',
      missionId: 'mission-1',
      acceptedHead: { branchId: 'main', revision: 4, effectiveGeneration: 1 },
      requestFingerprint: 'f'.repeat(64),
      deployingPlayerIds: ['pid_guest', 'pid_host'],
    },
    ...overrides,
  };
}

describe('isCoopMissionMatchId', () => {
  it.each([
    [MATCH_ID, true],
    [`coop-${'0'.repeat(64)}`, true],
    [`coop-${'AB'.repeat(32)}`, false],
    [`coop-${'a'.repeat(63)}`, false],
    [`coop-${'a'.repeat(65)}`, false],
    [`xcoop-${'a'.repeat(64)}`, false],
    [`${'a'.repeat(64)}`, false],
    ['session-local-1', false],
    [undefined, false],
  ])('%s -> %s', (value, expected) => {
    expect(isCoopMissionMatchId(value)).toBe(expected);
  });
});

describe('resolveCoopMissionEntry', () => {
  it('seats a deploying participant on the server-assigned side', () => {
    expect(resolveCoopMissionEntry(meta(), EXPECTED)).toEqual({
      kind: 'tactical',
      matchId: MATCH_ID,
      playerId: 'pid_guest',
      hostPlayerId: 'pid_host',
      localSide: GameSide.Player,
    });
  });

  it('carries who deployed each unit', () => {
    const entry = resolveCoopMissionEntry(
      meta({
        unitBootstrap: [
          { unitId: 'u-host', side: 'player', ownerPlayerId: 'pid_host' },
          { unitId: 'u-guest', side: 'player', ownerPlayerId: 'pid_guest' },
          { unitId: 'u-opponent', side: 'opponent' },
        ],
      }),
      EXPECTED,
    );
    expect(entry).toMatchObject({
      kind: 'tactical',
      unitOwners: new Map([
        ['u-host', 'pid_host'],
        ['u-guest', 'pid_guest'],
      ]),
    });
  });

  it('routes a participant who did not deploy to command HQ', () => {
    const entry = resolveCoopMissionEntry(
      meta({
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          deployingPlayerIds: ['pid_host'],
        },
      }),
      EXPECTED,
    );
    expect(entry).toEqual({ kind: 'command-hq' });
  });

  it('lets a host who did not deploy watch the battle on no side', () => {
    const entry = resolveCoopMissionEntry(
      meta({
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          deployingPlayerIds: ['pid_guest'],
        },
        unitBootstrap: [
          { unitId: 'u-guest', side: 'player', ownerPlayerId: 'pid_guest' },
        ],
      }),
      { ...EXPECTED, playerId: 'pid_host' },
    );
    expect(entry).toEqual({
      kind: 'tactical',
      matchId: MATCH_ID,
      playerId: 'pid_host',
      hostPlayerId: 'pid_host',
      unitOwners: new Map([['u-guest', 'pid_guest']]),
    });
  });

  it('reports a completed match as finished instead of seating anyone', () => {
    expect(
      resolveCoopMissionEntry(meta({ status: 'completed' }), EXPECTED),
    ).toEqual({ kind: 'completed' });
  });

  it.each([
    ['another match id', { matchId: `coop-${'cd'.repeat(32)}` }],
    [
      'another campaign',
      {
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          campaignId: 'campaign-2',
        },
      },
    ],
    [
      'another mission',
      {
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          missionId: 'mission-2',
        },
      },
    ],
    [
      'another campaign session',
      {
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          sessionId: 'session-2',
        },
      },
    ],
    ['no co-op mission receipt', { coopMission: undefined }],
    [
      'a legacy receipt without deploying players',
      {
        coopMission: {
          ...(meta() as { coopMission: object }).coopMission,
          deployingPlayerIds: undefined,
        },
      },
    ],
  ])('refuses %s as an unverified binding', (_label, overrides) => {
    expect(resolveCoopMissionEntry(meta(overrides), EXPECTED)).toEqual({
      kind: 'refused',
      reason: 'binding-mismatch',
    });
  });

  it('refuses a player the server does not list as a participant', () => {
    expect(
      resolveCoopMissionEntry(meta({ playerIds: ['pid_host'] }), EXPECTED),
    ).toEqual({ kind: 'refused', reason: 'not-a-participant' });
  });

  it('never guesses a side the server did not assign', () => {
    expect(
      resolveCoopMissionEntry(
        meta({ sideAssignments: [{ playerId: 'pid_host', side: 'player' }] }),
        EXPECTED,
      ),
    ).toEqual({ kind: 'refused', reason: 'binding-mismatch' });
  });

  it('maps an opponent assignment to the opponent side, not the player side', () => {
    const entry = resolveCoopMissionEntry(
      meta({
        sideAssignments: [
          { playerId: 'pid_host', side: 'player' },
          { playerId: 'pid_guest', side: 'opponent' },
        ],
      }),
      EXPECTED,
    );
    expect(entry).toMatchObject({
      kind: 'tactical',
      localSide: GameSide.Opponent,
    });
  });

  it('refuses a response that is not match metadata', () => {
    expect(resolveCoopMissionEntry({ meta: 'nope' }, EXPECTED)).toEqual({
      kind: 'refused',
      reason: 'binding-mismatch',
    });
    expect(
      resolveCoopMissionEntry(meta({ status: 'lobby' }), EXPECTED),
    ).toEqual({ kind: 'refused', reason: 'unavailable' });
  });
});
