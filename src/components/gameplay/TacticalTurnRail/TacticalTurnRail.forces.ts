/**
 * The rail's force groups. Two sides are read from the viewer's seat (their
 * force, then the other). A free-for-all has one named group per side, the
 * viewer's first and marked, each in its own side's colour.
 */
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { isFreeForAll } from '@/utils/gameplay/battleSides';

import type { ForceTone } from './TacticalTurnRail.tokens';

import { EXTRA_SIDE_LOOKS, isExtraSide, sideName } from '../sideLook';

export interface IRailForce {
  readonly id: string;
  readonly side: GameSide;
  readonly tone: ForceTone;
  /** "Allied", "Opponent" or "Charlie", without "Force". */
  readonly name: string;
  readonly colorClass?: string;
  readonly note?: string;
}

function sideTone(side: GameSide): ForceTone {
  if (isExtraSide(side)) return 'side';
  return side === GameSide.Player ? 'allied' : 'opposing';
}

export function railForces(
  sides: readonly GameSide[],
  playerSide: GameSide,
  seated: boolean,
): readonly IRailForce[] {
  if (isFreeForAll(sides)) {
    const own = seated ? playerSide : undefined;
    return [...sides]
      .sort((a, b) => Number(b === own) - Number(a === own))
      .map((side) => ({
        id: side,
        side,
        tone: sideTone(side),
        name: sideName(side, sides),
        colorClass: isExtraSide(side)
          ? EXTRA_SIDE_LOOKS[side].varClass
          : undefined,
        note: side === own ? 'You' : undefined,
      }));
  }
  const allied = seated ? playerSide : GameSide.Player;
  const opposing =
    allied === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  return [
    {
      id: 'allied',
      side: allied,
      tone: 'allied',
      name: seated ? 'Allied' : 'Player',
    },
    {
      id: 'opposing',
      side: opposing,
      tone: 'opposing',
      name: seated ? 'Opposing' : 'Opponent',
    },
  ];
}
