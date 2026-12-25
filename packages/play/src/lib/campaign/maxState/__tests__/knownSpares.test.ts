import type { IFullUnit } from '@/services/units/CanonicalUnitService';
/**
 * A save from before the names of a 'Mech's own gyro, cockpit and frames were
 * kept: a load finds them for repairs and writes nothing into the save.
 */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';

import galahad from '../../../../../../../public/data/units/battlemechs/1-age-of-war/advanced/Galahad GLH-1D.json';
import { rememberSpares, sparesOf } from '../knownSpares';
import {
  designFacts,
  reconcileAssignedUnitMaxStates,
  unitMaxStateFromAdapted,
} from '../unitMaxStateResolver';

const design = galahad as unknown as IFullUnit;
const unit = {
  unitId: 'u1',
  unitRef: design.id,
  unitSource: 'canonical' as const,
};
const copy = {
  kind: 'bound' as const,
  unitSource: 'canonical' as const,
  digest: 'd'.repeat(64),
  design,
};
const fresh = unitMaxStateFromAdapted(
  'u1',
  adaptUnitFromData(design),
  designFacts(design),
);
const load = async (saved: IUnitMaxState) =>
  (
    await reconcileAssignedUnitMaxStates([unit], { u1: saved }, async () =>
      Promise.resolve(copy as never),
    )
  ).get('u1');
const old = (from: IUnitMaxState, cBills = from.newPrice!.cBills) => {
  const { spares: _, ...newPrice } = from.newPrice!;
  // As read from a file: new objects, nothing remembered for them.
  return JSON.parse(
    JSON.stringify({ ...from, newPrice: { ...newPrice, cBills } }),
  ) as IUnitMaxState;
};

it('leaves an old save as it is and still knows the names', async () => {
  const saved = old(fresh);
  expect(sparesOf(saved)).toBeUndefined();
  const before = JSON.stringify(saved);
  expect(await load(saved)).toBeUndefined();
  expect(JSON.stringify(saved)).toBe(before);
  expect(fresh.newPrice!.spares?.gyro).toMatch(/Gyro \(\d+ Tons\)$/);
  expect(sparesOf(saved)).toEqual(fresh.newPrice!.spares);
  // A co-op refresh reads the same limits as new objects.
  expect(sparesOf(old(fresh))).toEqual(fresh.newPrice!.spares);
});

it('writes no names when the load corrects something else', async () => {
  const next = await load(old(fresh, 1));
  expect(next!.newPrice!.cBills).toBe(fresh.newPrice!.cBills);
  expect(next!.newPrice).not.toHaveProperty('spares');
  expect(sparesOf(next!)).toEqual(fresh.newPrice!.spares);
});

it('keeps the names a new unit was saved with', async () => {
  expect(await load(fresh)).toBeUndefined();
  rememberSpares(fresh, { gyro: 'Another' });
  expect(sparesOf(fresh)).toEqual(fresh.newPrice!.spares);
});
