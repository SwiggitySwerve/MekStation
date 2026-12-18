import type { ILocomotionLeg } from '@/types/gameplay';

export function leg(
  toQ: number,
  toR: number,
  mpCost: number,
  facingChange = 0,
  fromQ = 0,
  fromR = 0,
): ILocomotionLeg {
  return {
    from: { hex: { q: fromQ, r: fromR }, facingChange: 0 },
    to: { hex: { q: toQ, r: toR }, facingChange },
    path: [{ q: toQ, r: toR }],
    mpCost,
  };
}
