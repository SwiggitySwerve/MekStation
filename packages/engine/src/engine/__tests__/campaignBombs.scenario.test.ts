/**
 * A campaign's aircraft bomb out of the company's stores, which they share.
 * MekHQ e7adc2c6f unit/BombRearmer.java and BombUnloader.java.
 */
import type { IBombLoad, IGameSession, IGameUnit } from '@/types/gameplay';
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { ammoCapacityByBin } from '@/types/gameplay/AmmoTypes';
import { bombsInStores, bombsToLoad } from '@/utils/gameplay/aerospace/bombs';
import { planFlight } from '@/utils/gameplay/aerospace/flightState';
import { createAmmoConsumedEvent } from '@/utils/gameplay/gameEvents/statusChecksAmmo';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';

import type { InteractiveSession } from '../InteractiveSession';

import { chooseAIBombs } from '../aiBombing';
import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

const STUKA = 'aerospace/Stuka STU-K5';
const TORRENT = 'aerospace/Torrent Heavy Bomber';
const plane = (id: string, side = GameSide.Player, file = STUKA) =>
  adapted(file, side, id);

const own = (
  id: string,
  bombs: IBombLoad | undefined,
  file = STUKA,
): IGameUnit & { readonly campaignCondition: CampaignCondition } => {
  const { armor, structure, ammoConstruction } = plane(
    id,
    GameSide.Player,
    file,
  );
  return {
    ...pilot(id, GameSide.Player),
    campaignCondition: {
      pilotWounds: 0,
      heat: 0,
      armor,
      structure,
      ammo: ammoCapacityByBin(ammoConstruction) ?? {},
      ...(bombs && { bombs }),
    },
  };
};

/** Two aircraft of the company and one enemy, about to move. */
function battle(
  bombs: IBombLoad | undefined,
  file = STUKA,
): InteractiveSession {
  const session = new GameEngine({
    seed: 5,
    mapRadius: 12,
    turnLimit: 8,
  }).createInteractiveSession(
    [plane('lead', GameSide.Player, file), plane('wing')],
    [plane('enemy', GameSide.Opponent)],
    [
      own('lead', bombs, file),
      own('wing', bombs),
      pilot('enemy', GameSide.Opponent),
    ],
  );
  for (let step = 0; session.getState().phase !== GamePhase.Movement; step++) {
    if (step > 10) throw new Error('Never reached the Movement phase');
    session.advancePhase();
  }
  return session;
}

const unitOf = (session: InteractiveSession, id: string) => {
  const unit = session.getState().units[id];
  if (!unit) throw new Error(`No ${id}`);
  return unit;
};

const orders = (he: number, cluster = 0) => ({
  velocity: 1,
  altitude: 5,
  turns: [],
  bombs: { he, cluster },
});

const refusal = (session: InteractiveSession, id: string, he: number) => {
  const plan = planFlight(unitOf(session, id), orders(he), session.getGrid());
  return plan.ok ? undefined : plan.reason;
};

const used = (session: InteractiveSession, id: string) =>
  deriveUnitCombatDeltas(session.getSession()).find(
    ({ unitId }) => unitId === id,
  )?.bombsUsed;

it('shares the bombs in stores between the aircraft of the company', () => {
  const session = battle({ he: 6, cluster: 0 });
  expect(bombsToLoad(unitOf(session, 'lead'))).toBe(6);
  expect(bombsToLoad(unitOf(session, 'lead'), 'cluster')).toBe(0);
  // The enemy brings its own.
  expect(bombsToLoad(unitOf(session, 'enemy'))).toBe(20);
  expect(refusal(session, 'lead', 7)).toBe('The stores hold 6 of its HE Bombs');

  session.fly('lead', orders(4));
  expect(bombsInStores(unitOf(session, 'wing'))).toEqual({ he: 2, cluster: 0 });
  expect(refusal(session, 'wing', 3)).toBe('The stores hold 2 of its HE Bombs');
  expect(refusal(session, 'wing', 2)).toBeUndefined();
  expect(bombsToLoad(unitOf(session, 'enemy'))).toBe(20);
});

it('names the bomb the stores are short of', () => {
  const session = battle({ he: 1, cluster: 4 });
  expect(refusal(session, 'lead', 2)).toBe('The stores hold 1 of its HE Bombs');
});

it('flies without bombs where the opening counts none', () => {
  const session = battle(undefined);
  expect(bombsToLoad(unitOf(session, 'lead'))).toBe(0);
  expect(bombsInStores(unitOf(session, 'lead'))).toBeUndefined();
});

it('charges what was dropped or lost, not what came back', () => {
  const session = battle({ he: 6, cluster: 2 });
  session.fly('lead', orders(4, 1));
  session.fly('enemy', orders(3));
  expect(used(session, 'lead')).toBeUndefined();

  const { events, id } = session.getSession();
  const lost = appendEvent(session.getSession(), {
    id: 'lost',
    gameId: id,
    sequence: events.length,
    timestamp: events[0]!.timestamp,
    turn: 1,
    phase: GamePhase.Movement,
    type: GameEventType.UnitDestroyed,
    payload: { unitId: 'lead', cause: 'damage' },
  });
  const deltas = deriveUnitCombatDeltas(lost);
  expect(deltas.map(({ unitId, bombsUsed }) => [unitId, bombsUsed])).toEqual([
    ['lead', { he: 4, cluster: 1 }],
    ['wing', undefined],
    ['enemy', undefined],
  ]);
});

it('lets the computer load no more than the stores hold', () => {
  const load = (he: number) => {
    const session = battle({ he, cluster: 9 });
    return chooseAIBombs(session.getSession(), unitOf(session, 'lead'));
  };
  expect(load(20)).toEqual({ he: 5, cluster: 0 });
  expect(load(3)).toEqual({ he: 3, cluster: 0 });
  expect(load(0)).toBeUndefined();
});

it('takes the bombs of a bomb bay out of the same stores', () => {
  const session = battle({ he: 6, cluster: 0 }, TORRENT);
  const load = (bombs: number, bay: number) => ({
    ...orders(bombs),
    bayBombs: { he: bay, cluster: 0 },
  });
  const plan = planFlight(
    unitOf(session, 'lead'),
    load(3, 4),
    session.getGrid(),
  );
  expect(plan).toEqual({
    ok: false,
    reason: 'The stores hold 6 of its HE Bombs',
  });
  session.fly('lead', load(1, 4));
  expect(bombsInStores(unitOf(session, 'wing'))).toEqual({ he: 1, cluster: 0 });
  expect(used(session, 'lead')).toBeUndefined();
});

describe('weapons for the bomb points', () => {
  const stock = { he: 0, cluster: 0, rocketPod: 3, tagPod: 1 };
  const pods = (rocketPod: number, tagPod = 0) => ({
    ...orders(0),
    bombs: { he: 0, cluster: 0, rocketPod, tagPod },
  });

  it('come out of the same stores', () => {
    const session = battle(stock);
    const reason = (rocketPod: number) => {
      const lead = unitOf(session, 'lead');
      const plan = planFlight(lead, pods(rocketPod), session.getGrid());
      return plan.ok ? undefined : plan.reason;
    };
    expect(reason(4)).toBe('The stores hold 3 of its Rocket Launcher 10 Pods');
    session.fly('lead', pods(2, 1));
    expect(bombsInStores(unitOf(session, 'wing'))).toEqual({
      he: 0,
      cluster: 0,
      rocketPod: 1,
    });
  });

  it('charge those that fired and leave no rounds in the unit', () => {
    const session = battle(stock);
    session.fly('lead', pods(2, 1));
    const result = (game: IGameSession) =>
      deriveUnitCombatDeltas(game).find(({ unitId }) => unitId === 'lead');
    const before = result(session.getSession());
    expect(before?.bombsUsed).toBeUndefined();
    expect(Object.keys(before?.ammoRemaining ?? {}).join()).not.toMatch(/pod/);

    const game = session.getSession();
    const fired = appendEvent(
      game,
      createAmmoConsumedEvent(
        game.id,
        game.events.length,
        game.currentState.turn,
        GamePhase.WeaponAttack,
        'lead',
        'rocket-pod-1',
        'rocket-pod',
        1,
        0,
      ),
    );
    expect(result(fired)?.bombsUsed).toEqual({
      he: 0,
      cluster: 0,
      rocketPod: 1,
    });
  });
});

it('replays to the same battle', () => {
  const session = battle({ he: 6, cluster: 0 });
  session.fly('lead', orders(4));
  const { id, events } = session.getSession();
  expect(
    loadReplayLibraryNdjson(
      events.map((event) => JSON.stringify(event)).join('\n'),
      'stores',
    ).kind,
  ).toBe('loaded');
  expect(hydrateGameSessionFromEvents(id, events).currentState.units).toEqual(
    session.getState().units,
  );
});
