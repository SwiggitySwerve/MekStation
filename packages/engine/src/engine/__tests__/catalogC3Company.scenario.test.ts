/**
 * A C3 company of real catalog units, formed by the player's order on turn 1
 * (MegaMek 48fcb2f64, C3Util.java:505-597): a slave of one lance takes its
 * range from a slave of another, in the player's battle and the simulator.
 */
import type { IAttackDeclaredPayload, IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { c3CompanyHead } from '@/utils/gameplay/c3Network/state';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { adapted, pilot } from './catalogBattle';

const UNITS = 'battlemechs/4-clan-invasion/advanced/';
const SIDE: Readonly<Record<string, string>> = {
  hq: `${UNITS}Cyclops CP-11-C`,
  alpha: `${UNITS}BattleMaster BLR-K3`,
  bravo: `${UNITS}Daimyo DMO-5K`,
  shooter: `${UNITS}Hermes HER-4K`,
  spotter: `${UNITS}Hermes HER-4K`,
};

/** Order of the links: each lance, then both lance masters under the head. */
const LINKS = [
  ['shooter', 'alpha'],
  ['spotter', 'bravo'],
  ['alpha', 'hq'],
  ['bravo', 'hq'],
] as const;

function battle(company: boolean) {
  const player = Object.entries(SIDE).map(([id, file]) =>
    adapted(file, GameSide.Player, id),
  );
  const target = adapted(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    GameSide.Opponent,
    'target',
  );
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    player,
    [target],
    [
      ...player.map(({ id }) => pilot(id, GameSide.Player)),
      pilot('target', GameSide.Opponent),
    ],
    {},
    () => 3,
    [],
    ['elimination'],
    7,
  );
  if (company) {
    for (const [unitId, peerId] of LINKS) {
      session.chooseC3Network(unitId, peerId);
    }
  }
  const state = () => session.getSession().currentState;
  const reach = (phase: GamePhase): void => {
    for (let steps = 0; steps < 10 && state().phase !== phase; steps++) {
      session.advancePhase();
    }
    expect(state().phase).toBe(phase);
  };
  // The spotter runs to two hexes from the target; the shooter walks to 11.
  reach(GamePhase.Movement);
  const at = state().units.target.position;
  const from = state().units.shooter.position;
  session.applyMovement(
    'spotter',
    { q: at.q, r: at.r + 2 },
    Facing.North,
    MovementType.Run,
  );
  session.applyMovement(
    'shooter',
    { q: from.q, r: from.r - 2 },
    Facing.North,
    MovementType.Walk,
  );
  reach(GamePhase.WeaponAttack);
  return { session, state, player, target };
}

const declared = (events: readonly IGameEvent[]): IAttackDeclaredPayload =>
  events.findLast((e) => e.type === GameEventType.AttackDeclared)!
    .payload as IAttackDeclaredPayload;

describe('a C3 company of catalog units', () => {
  it('links nothing by itself and one company by the orders', () => {
    expect(battle(false).state().c3Network?.networks ?? []).toEqual([]);
    const { networks } = battle(true).state().c3Network!;
    expect(networks).toHaveLength(1);
    expect(networks[0].members).toHaveLength(5);
    expect(c3CompanyHead(networks[0])).toBe('hq');
  });

  const shot = (company: boolean) => {
    const { session, state, player } = battle(company);
    const shooter = player.find(({ id }) => id === 'shooter')!;
    const weapons = shooter.weapons.map((weapon) => weapon.id);
    const live = session.getSession();

    const events: IGameEvent[] = [];
    const bot = new BotPlayer(new SeededRandom(1));
    bot.playAttackPhase = () => ({
      type: GameEventType.AttackDeclared,
      payload: { attackerId: 'shooter', targetId: 'target', weapons },
    });
    runWeaponAttackForUnit({
      unitId: 'shooter',
      events,
      gameId: live.id,
      grid: createRecoveredGridFromSession(live),
      currentState: live.currentState,
      botPlayer: bot,
      allAIUnits: [
        toAIUnitState(live.currentState.units.shooter, shooter.weapons, 4),
      ],
      d6Roller: () => 3,
      weaponsByUnit: new Map([['shooter', shooter.weapons]]),
      getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
    });

    session.applyAttack('shooter', 'target', weapons);
    return {
      player: declared(session.getSession().events),
      simulator: declared(events),
    };
  };

  it('gives a slave the range of a slave in another lance', () => {
    const alone = shot(false);
    const linked = shot(true);
    const c3 = linked.player.modifiers.find((m) => m.name === 'C3 Network');

    expect(c3).toBeDefined();
    expect(linked.player.toHitNumber).toBeLessThan(alone.player.toHitNumber);
    expect(linked.simulator.toHitNumber).toBe(linked.player.toHitNumber);
    expect(alone.simulator.toHitNumber).toBe(alone.player.toHitNumber);
  });
});
