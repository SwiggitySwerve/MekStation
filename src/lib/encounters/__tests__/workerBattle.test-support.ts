import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import locust from '../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';

const design = JSON.parse(JSON.stringify(locust));
const sides = [
  ['player-1', GameSide.Player],
  ['opponent-1', GameSide.Opponent],
] as const;

/** One Locust a side, built afresh on each call. */
export function locustDuel() {
  const [player, opponent] = sides.map(([id, side]) => ({
    ...adaptUnitFromData(design, { side }),
    id,
  }));
  return {
    playerUnits: [player!],
    opponentUnits: [opponent!],
    gameUnits: sides.map(([id, side]) => ({
      id,
      name: id,
      side,
      unitRef: id,
      pilotRef: 'default',
      gunnery: 4,
      piloting: 5,
    })),
  };
}
