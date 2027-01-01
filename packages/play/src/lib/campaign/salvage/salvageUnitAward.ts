/** The award a whole salvaged unit came from. Rules: salvage/RULES.md. */
import type {
  ISalvageAllocation,
  ISalvageCandidate,
} from '@/types/campaign/Salvage';

type Allocations = Readonly<Record<string, ISalvageAllocation>>;

/**
 * The company's one award of a whole unit with this id. Enemy unit ids repeat
 * between battles, so with several awards it is undefined.
 */
export function soleUnitAward(
  allocations: Allocations | undefined,
  unitId: string,
):
  | { readonly allocationId: string; readonly candidate: ISalvageCandidate }
  | undefined {
  const awards = Object.entries(allocations ?? {}).flatMap(
    ([allocationId, { mercenaryAward }]) =>
      mercenaryAward.candidates
        .filter(
          (candidate) =>
            candidate.source === 'unit' && candidate.unitId === unitId,
        )
        .map((candidate) => ({ allocationId, candidate })),
  );
  return awards.length === 1 ? awards[0] : undefined;
}

/**
 * The allocations with the unit's award recorded as accepted, or undefined when
 * that changes nothing: it is recorded already, or no single award has the id.
 */
export function withUnitTaken(
  allocations: Allocations | undefined,
  unitId: string,
): Allocations | undefined {
  const award = soleUnitAward(allocations, unitId);
  if (!allocations || !award || award.candidate.status === 'accepted') return;
  const { allocationId, candidate } = award;
  const allocation = allocations[allocationId];
  if (!allocation) return;
  return {
    ...allocations,
    [allocationId]: {
      ...allocation,
      mercenaryAward: {
        ...allocation.mercenaryAward,
        candidates: allocation.mercenaryAward.candidates.map((other) =>
          other === candidate ? { ...other, status: 'accepted' } : other,
        ),
      },
    },
  };
}
