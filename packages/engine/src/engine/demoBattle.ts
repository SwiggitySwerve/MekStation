/**
 * The playable example and its recording start from one seeded stock duel.
 * Neither creates a player match, publishes an outcome or writes a recovery log.
 */
import { GameSide, type IGameEvent, type IGameUnit } from '@/types/gameplay';

import type { InteractiveSession } from './GameEngine';

import { adaptUnit } from './adapters/CompendiumAdapter';
import { createLiveBattleEngine } from './createLiveBattleEngine';
import { finishSpectatorBattle } from './spectatorTurn';

const PILOT = { gunnery: 4, piloting: 5 };
const playerUnit: IGameUnit = {
  ...PILOT,
  id: 'unit-player-1',
  side: GameSide.Player,
  unitRef: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  pilotRef: 'Captain Marcus Chen',
};
const opponentUnit: IGameUnit = {
  ...PILOT,
  id: 'unit-opponent-1',
  side: GameSide.Opponent,
  unitRef: 'hunchback-hbk-4g',
  name: 'Hunchback HBK-4G',
  pilotRef: 'Lieutenant Sarah Walsh',
};
const duel: readonly IGameUnit[] = [playerUnit, opponentUnit];

/** Build the catalog design that fights under a demo unit's id. */
async function loadDuelUnit(unit: IGameUnit) {
  const design = await adaptUnit(unit.unitRef, {
    ...PILOT,
    side: unit.side,
  });
  if (!design) throw new Error(`Cannot load the demo unit ${unit.name}.`);
  return { ...design, id: unit.id };
}

export async function createDemoBattle(): Promise<InteractiveSession> {
  const [player, opponent] = await Promise.all([
    loadDuelUnit(playerUnit),
    loadDuelUnit(opponentUnit),
  ]);
  const engine = createLiveBattleEngine({
    seed: 987,
    mapRadius: 5,
    turnLimit: 4,
  });
  return engine.createInteractiveSession(
    [player],
    [opponent],
    duel,
    undefined,
    { id: 'demo' },
  );
}

/** Record actual AI decisions and their resolved rolls so the player can scrub to any event. */
export async function createDemoRecording(): Promise<readonly IGameEvent[]> {
  return finishSpectatorBattle(await createDemoBattle()).events;
}
