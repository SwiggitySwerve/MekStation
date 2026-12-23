import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameEventType } from '@/types/gameplay';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import {
  hydrateGameSessionFromEvents,
  resolveAttack,
} from '@/utils/gameplay/gameSession';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { InteractiveSession } from '../InteractiveSession';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { makeGrid, makeMediumLaser, newEvents } from './attackSessionFixtures';

const grid = makeGrid(8);
const laser = makeMediumLaser('laser');

export function forecast(session: IGameSession, weapon = laser, board = grid) {
  const { p1, e1 } = session.currentState.units;
  const attacker = toAIUnitState(p1, [weapon]);
  const target = toAIUnitState(e1, []);
  const options = {
    currentState: session.currentState,
    events: session.events,
    optionalRules: session.config.optionalRules,
    rosterUnits: session.units,
    environmentalConditions: session.config.environmentalConditions,
  };
  const shooter = withAttackSight(attacker, [target], board, options);
  return estimateAIAttackToHit(shooter, target, { grid: board, weapon })
    .finalToHit;
}

export function plan(
  weapon: IWeapon,
  modes: Pick<
    IAttackEvent['payload'],
    'weaponModes' | 'indirectWeaponIds'
  > = {},
): IAttackEvent {
  return {
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'p1',
      targetId: 'e1',
      weapons: [weapon.id],
      ...modes,
    },
  };
}

export function simulate(
  session: IGameSession,
  weapon: IWeapon,
  attackEvent = plan(weapon),
  die: number | (() => number) = 1,
  board = grid,
  roster: readonly IWeapon[] = [weapon],
) {
  const events = [...session.events];
  const botPlayer = new BotPlayer(new SeededRandom(9));
  jest.spyOn(botPlayer, 'playAttackPhase').mockReturnValue(attackEvent);
  // By default, a miss isolates declaration and resource consumption.
  const d6Roller = jest.fn(typeof die === 'function' ? die : () => die);
  const weaponsByUnit = new Map([['p1', roster]]);
  const state = runWeaponAttackForUnit({
    currentState: session.currentState,
    unitId: 'p1',
    botPlayer,
    grid: board,
    allAIUnits: Object.values(session.currentState.units).map((u) =>
      toAIUnitState(u, weaponsByUnit.get(u.id)),
    ),
    events,
    gameId: session.id,
    d6Roller,
    weaponsByUnit,
    optionalRules: session.config.optionalRules,
    environmentalConditions: session.config.environmentalConditions,
    getOrSeedManifest: createWeaponAttackManifestResolver(undefined),
  });
  return { events: events.slice(session.events.length), state, d6Roller };
}

export function declaration(
  events: readonly IGameEvent[],
): IAttackDeclaredPayload {
  const shots = events.filter((e) => e.type === GameEventType.AttackDeclared);
  expect(shots).toHaveLength(1);
  return shots[0].payload as IAttackDeclaredPayload;
}

export function declaredBy(
  path: 'interactive' | 'gridless' | 'complete' | 'runner',
  session: IGameSession,
  weapon: IWeapon,
) {
  if (path === 'runner') return declaration(simulate(session, weapon).events);
  const input = {
    session,
    attackerId: 'p1',
    targetId: 'e1',
    weaponIds: [weapon.id],
    weaponsByUnit: new Map([['p1', [weapon]]]),
    grid: path === 'gridless' ? undefined : grid,
  };
  const result =
    path === 'complete'
      ? declareAuthoritativeAIAttack({
          ...input,
          attackEvent: plan(weapon),
          compactRedundantEnrichment: true,
        })
      : applyInteractiveSessionAttack(input);
  return declaration(newEvents(session, result));
}

export function queue(values: readonly number[]) {
  let index = 0;
  return jest.fn(() => {
    const d6 = values[index++];
    if (d6 === undefined) throw Error('Unexpected draw ' + index);
    return d6;
  });
}

export function inputFor(
  session: IGameSession,
  weapons: readonly IWeapon[] = [laser],
  board = grid,
) {
  return {
    session,
    attackerId: 'p1',
    targetId: 'e1',
    weaponIds: weapons.map((w) => w.id),
    weaponsByUnit: new Map([['p1', weapons]]),
    grid: board,
  };
}

export function resolveBoth(
  session: IGameSession,
  dice: readonly number[],
  weapons: readonly IWeapon[] = [laser],
  board = grid,
) {
  const input = inputFor(session, weapons, board);
  const declared = applyInteractiveSessionAttack(input);
  const event = newEvents(session, declared).find(
    (e) => e.type === GameEventType.AttackDeclared,
  );
  if (!event) throw Error('Missing declaration');
  const die = queue(dice);
  const live = resolveAttack(
    declared,
    event,
    () => roll2d6(die),
    die,
    input.weaponsByUnit,
    board,
  );
  const proposal = plan(weapons[0]);
  const runner = simulate(
    session,
    weapons[0],
    { ...proposal, payload: { ...proposal.payload, weapons: input.weaponIds } },
    queue(dice),
    board,
    weapons,
  );
  return { live, events: newEvents(declared, live), runner, die };
}

export function payloads(events: readonly IGameEvent[], type: GameEventType) {
  return events.filter((e) => e.type === type).map((e) => e.payload);
}

export function expectRebuild(
  events: readonly IGameEvent[],
  live: IGameSession,
  id: string,
) {
  const loaded = loadReplayLibraryNdjson(
    events.map((e) => JSON.stringify(e)).join('\n'),
    'ranged-native-hit',
  );
  if (loaded.kind === 'blocked')
    throw Error(JSON.stringify(loaded).slice(0, 1300));
  if (loaded.kind !== 'loaded') throw Error('Unreadable battle');
  const recovered = hydrateGameSessionFromEvents(live.id, loaded.events);
  expect(recovered.currentState.units[id]).toEqual(live.currentState.units[id]);
}

export function resolveRecoveredPhase(
  declared: IGameSession,
  dice: readonly number[],
) {
  const die = queue(dice);
  const engine = InteractiveSession.fromHydratedSession(
    hydrateGameSessionFromEvents(
      declared.id,
      JSON.parse(JSON.stringify(declared.events)) as IGameEvent[],
    ),
    {
      random: new SeededRandom(19),
      d6Roller: die,
      suppressOutcomePublication: true,
    },
  );
  engine.advancePhase();
  return { engine, die };
}
