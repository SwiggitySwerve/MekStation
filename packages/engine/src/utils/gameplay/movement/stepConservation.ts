/** The MP check on a decomposed move: its steps add up to what was spent. */
import type { IJumpStep, ILateralStep } from '@/types/gameplay';

import type { IMovementDecomposition } from './eventPathDecomposition';

export function assertMovementStepConservation(
  decomposition: IMovementDecomposition,
  mpUsed: number,
): void {
  const jumpMp = decomposition.steps
    .filter((s): s is IJumpStep => s.kind === 'jump')
    .reduce((acc, s) => acc + s.mpCost, 0);
  const lateralMp = decomposition.steps
    .filter((s): s is ILateralStep => s.kind === 'lateral')
    .reduce((acc, s) => acc + s.mpCost, 0);
  const lateralStepCount = decomposition.steps.filter(
    (s) => s.kind === 'lateral',
  ).length;
  const lateralSurcharge = lateralMp - lateralStepCount;
  const total =
    decomposition.straightHexes +
    decomposition.turningMpCost +
    jumpMp +
    lateralSurcharge;

  if (total !== mpUsed) {
    throw new Error(
      `[movement-step decomposition] conservation violation: ` +
        `straightHexes(${decomposition.straightHexes}) + ` +
        `turningMpCost(${decomposition.turningMpCost}) + ` +
        `jumpMp(${jumpMp}) + ` +
        `lateralSurcharge(${lateralSurcharge}) = ${total} !== mpUsed(${mpUsed})`,
    );
  }
}
