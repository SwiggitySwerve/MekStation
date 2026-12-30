/**
 * The rail's force groups. Two sides are read from the viewer's seat (their
 * force, then the other). A free-for-all has one named group per side, the
 * viewer's first and marked, each in its own side's colour.
 */
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { isFreeForAll } from '@/utils/gameplay/battleSides';

import type { IRailUnit } from './TacticalTurnRail.types';

import { EXTRA_SIDE_LOOKS, isExtraSide, sideName } from '../sideLook';
import { STATUS_AVAILABILITY, type ForceTone } from './TacticalTurnRail.tokens';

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
      name: seated ? 'Enemy' : 'Opponent',
    },
  ];
}

export function forceSummary(units: readonly IRailUnit[]): string {
  const terminalCount = (status: IRailUnit['status']): number =>
    units.filter((unit) => unit.status === status).length;
  const eliminatedCount = terminalCount('destroyed');
  const withdrawnCount = terminalCount('withdrawn');
  const capturedCount = terminalCount('captured');
  const operationalCount =
    units.length - eliminatedCount - withdrawnCount - capturedCount;

  const remaining = units.filter(
    (unit) => STATUS_AVAILABILITY[unit.status] === 'available',
  ).length;
  return [
    `${remaining} available`,
    `${operationalCount} operational`,
    eliminatedCount > 0 && `${eliminatedCount} eliminated`,
    withdrawnCount > 0 && `${withdrawnCount} withdrawn`,
    capturedCount > 0 && `${capturedCount} captured`,
  ]
    .filter(Boolean)
    .join(' · ');
}
