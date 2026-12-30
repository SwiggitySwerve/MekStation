/**
 * The rail's force groups. Two sides are read from the viewer's seat (their
 * force, then the other). A free-for-all has one named group per side, the
 * viewer's first and marked, with its seat name.
 */
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { isFreeForAll } from '@/utils/gameplay/battleSides';

import type { IRailUnit } from './TacticalTurnRail.types';

import { sideLook, sideName } from '../sideLook';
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

export function railForces(
  sides: readonly GameSide[],
  playerSide: GameSide,
  seated: boolean,
): readonly IRailForce[] {
  const viewer = seated ? playerSide : null;
  if (isFreeForAll(sides)) {
    return [...sides]
      .sort((a, b) => Number(b === viewer) - Number(a === viewer))
      .map((side) => {
        const { tone, varClass } = sideLook(side, viewer);
        return {
          id: side,
          side,
          tone,
          name: sideName(side, sides),
          colorClass: varClass || undefined,
          note: side === viewer ? 'You' : undefined,
        };
      });
  }
  const allied = seated ? playerSide : GameSide.Player;
  const opposing =
    allied === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  return [
    {
      id: 'allied',
      side: allied,
      tone: sideLook(allied, viewer).tone,
      name: seated ? 'Allied' : 'Player',
    },
    {
      id: 'opposing',
      side: opposing,
      tone: sideLook(opposing, viewer).tone,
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
