/**
 * Fragmentation LRMs and SRMs, followed by the bin that holds them (MegaMek
 * 48fcb2f64a1b LRMFragHandler.java, SRMFragHandler.java). A platoon takes one
 * hit of the whole rack, without its table row or the doubling of a mechanized
 * one; any other unit and a building take nothing, and woods double damage.
 */
import type { IAmmoSlotState } from '@/types/gameplay';

type Round = Pick<IAmmoSlotState, 'munition'> | undefined | null;

export function isFragmentationBin(bin: Round): boolean {
  return bin?.munition === 'fragmentation';
}

/** What the usual damage to a hex is multiplied by. */
export function fragmentationHexFactor(bin: Round, targetKind: string): number {
  if (!isFragmentationBin(bin)) return 1;
  return targetKind === 'building' ? 0 : 2;
}
