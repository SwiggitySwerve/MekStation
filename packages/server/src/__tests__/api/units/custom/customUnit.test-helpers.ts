import { getUnitRepository } from '@/services/units/UnitRepository';

/** Saves a Marauder design of this variant and returns its id. */
export function createUnit(variant: string, extra: object = {}): string {
  const created = getUnitRepository().create({
    chassis: 'Marauder',
    variant,
    data: { chassis: 'Marauder', variant, tonnage: 75, ...extra },
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}
