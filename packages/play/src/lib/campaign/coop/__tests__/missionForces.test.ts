import type {
  ICampaignEvent,
  IMissionForceChosenPayload,
} from '@/types/campaign/CampaignSync';

import {
  decideMissionForce,
  missionForcesOf,
  missionParticipation,
  type MissionForces,
} from '../missionForces';

const MISSION = 'mission-1';
const forceUnits = { alpha: ['a1'], bravo: ['b1'], charlie: ['c1'], bare: [] };

function pick(
  playerId: string,
  forceId?: string,
  choice: 'deploy' | 'command-hq' = forceId ? 'deploy' : 'command-hq',
  missionId = MISSION,
): IMissionForceChosenPayload {
  return {
    missionId,
    playerId,
    choice,
    ...(forceId === undefined ? {} : { forceId }),
  };
}

function chosen(
  payload: IMissionForceChosenPayload,
  sequence: number,
): ICampaignEvent {
  return {
    type: 'MissionForceChosen',
    sequence,
    campaignId: 'c',
    ts: '2026-12-23T00:00:00.000Z',
    authorPlayerId: payload.playerId,
    scope: 'campaign',
    payload,
  };
}

function picksOf(...payloads: IMissionForceChosenPayload[]): MissionForces {
  return missionForcesOf(payloads.map(chosen));
}

function decide(
  picks: MissionForces,
  actorId: string,
  wanted: IMissionForceChosenPayload,
) {
  return decideMissionForce({
    picks,
    forceUnits,
    actorId,
    gameMasterId: 'gm',
    isParticipant: (id) => ['gm', 'ann', 'ben'].includes(id),
    pick: wanted,
  });
}

describe('mission forces', () => {
  it('gives a player any free force and refuses one another player has', () => {
    const picks = picksOf(pick('ann', 'alpha'));
    expect(decide(picks, 'ben', pick('ben', 'bravo'))).toEqual({
      ok: true,
      unchanged: false,
    });
    expect(decide(picks, 'ben', pick('ben', 'alpha'))).toEqual({
      ok: false,
      reason: 'foreign-force',
    });
    // The same force is free for another mission.
    expect(
      decide(picks, 'ben', pick('ben', 'alpha', 'deploy', 'mission-2')).ok,
    ).toBe(true);
  });

  it('lets a player change their mind, which frees the old force', () => {
    const picks = picksOf(pick('ann', 'alpha'), pick('ann', 'bravo'));
    expect(picks).toEqual([pick('ann', 'bravo')]);
    expect(decide(picks, 'ben', pick('ben', 'alpha')).ok).toBe(true);
    expect(decide(picks, 'ann', pick('ann', 'bravo'))).toEqual({
      ok: true,
      unchanged: true,
    });
  });

  it('lets only the game master pick for another player', () => {
    expect(decide([], 'ann', pick('ben', 'alpha'))).toEqual({
      ok: false,
      reason: 'host-only',
    });
    expect(decide([], 'gm', pick('ben', 'alpha')).ok).toBe(true);
    expect(decide([], 'gm', pick('stranger', 'alpha'))).toEqual({
      ok: false,
      reason: 'not-a-participant',
    });
  });

  it('swaps two players when the game master gives one the force of the other', () => {
    const before = [pick('ann', 'alpha'), pick('ben', 'bravo')];
    expect(decide(picksOf(...before), 'gm', pick('ben', 'alpha')).ok).toBe(
      true,
    );
    expect(picksOf(...before, pick('ben', 'alpha'))).toEqual([
      pick('ann', 'bravo'),
      pick('ben', 'alpha'),
    ]);
  });

  it('leaves the other player in Command HQ when there is nothing to swap', () => {
    expect(picksOf(pick('ann', 'alpha'), pick('ben', 'alpha'))).toEqual([
      pick('ann'),
      pick('ben', 'alpha'),
    ]);
  });

  it('needs a force with units to deploy and none for Command HQ', () => {
    expect(decide([], 'ann', pick('ann', undefined, 'deploy'))).toEqual({
      ok: false,
      reason: 'force-required',
    });
    expect(decide([], 'ann', pick('ann', 'bare'))).toEqual({
      ok: false,
      reason: 'empty-force',
    });
    expect(decide([], 'ann', pick('ann', 'gone'))).toEqual({
      ok: false,
      reason: 'foreign-force',
    });
    expect(decide([], 'ann', pick('ann')).ok).toBe(true);
  });

  it('frees the forces of a removed player', () => {
    const events: ICampaignEvent[] = [
      chosen(pick('ann', 'alpha'), 0),
      chosen(pick('ben', 'bravo'), 1),
      {
        type: 'ParticipantRemoved',
        sequence: 2,
        campaignId: 'c',
        ts: '2026-12-23T00:00:00.000Z',
        authorPlayerId: 'gm',
        scope: 'campaign',
        payload: { participantId: 'ann' },
      },
    ];
    expect(missionForcesOf(events)).toEqual([pick('ben', 'bravo')]);
  });

  it('reads the units a force holds now and drops a force that is gone', () => {
    const picks = picksOf(pick('gm'), pick('ann', 'alpha'), pick('ben', 'old'));
    const records = missionParticipation({
      picks,
      missionId: MISSION,
      matchId: 'm',
      gameMasterId: 'gm',
      forceUnits: { alpha: ['a1', 'a2'] },
    });
    expect(
      records.map(({ playerId, role, force }) => [
        playerId,
        role,
        force?.unitIds,
      ]),
    ).toEqual([
      ['gm', 'host', undefined],
      ['ann', 'guest', ['a1', 'a2']],
    ]);
  });
});

describe('a force holding a unit that stays home', () => {
  const unitStaysHome = (unitId: string): boolean => unitId === 'a1';
  const attempt = (
    picks: MissionForces,
    actorId: string,
    wanted: IMissionForceChosenPayload,
    asDefault?: boolean,
  ) =>
    decideMissionForce({
      picks,
      forceUnits,
      unitStaysHome,
      actorId,
      gameMasterId: 'gm',
      isParticipant: () => true,
      pick: wanted,
      asDefault,
    });
  const refused = { ok: false, reason: 'unit-stays-home' };

  it('is refused to its player, to the game master and as a default', () => {
    expect(attempt([], 'ann', pick('ann', 'alpha'))).toEqual(refused);
    expect(attempt([], 'gm', pick('ann', 'alpha'))).toEqual(refused);
    expect(attempt([], 'gm', pick('gm', 'alpha'), true)).toEqual(refused);
    // Asking again for the pick that stood before the damage is refused too.
    expect(
      attempt(picksOf(pick('ann', 'alpha')), 'ann', pick('ann', 'alpha')),
    ).toEqual(refused);
  });

  it('leaves the other forces and Command HQ open', () => {
    expect(attempt([], 'ann', pick('ann', 'bravo')).ok).toBe(true);
    expect(attempt([], 'ann', pick('ann')).ok).toBe(true);
  });

  it('lets a default replace a pick that no longer counts', () => {
    const picks = picksOf(pick('gm', 'alpha'));
    expect(attempt(picks, 'gm', pick('gm', 'bravo'), true)).toEqual({
      ok: true,
      unchanged: false,
    });
    expect(
      attempt(picksOf(pick('gm', 'bravo')), 'gm', pick('gm', 'charlie'), true),
    ).toEqual({ ok: true, unchanged: true });
  });
});
