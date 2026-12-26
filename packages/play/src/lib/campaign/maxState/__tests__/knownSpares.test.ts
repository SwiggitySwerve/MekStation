import type { IFullUnit } from '@/services/units/CanonicalUnitService';
/**
 * A save from before the names of a 'Mech's own gyro, cockpit and frames were
 * kept: a load finds them for repairs and writes nothing into the save.
 */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { mechCrewOf } from '@/lib/campaign/personnel/knownSeats';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';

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

it('knows the armor of a save whose names came without it', async () => {
  const { armor: _, ...spares } = fresh.newPrice!.spares!;
  const saved = JSON.parse(
    JSON.stringify({ ...fresh, newPrice: { ...fresh.newPrice!, spares } }),
  ) as IUnitMaxState;
  expect(sparesOf(saved)).toEqual(spares);
  expect(await load(saved)).toBeUndefined();
  expect(saved.newPrice!.spares).toEqual(spares);
  expect(sparesOf(saved)).toEqual(fresh.newPrice!.spares);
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

// Both are kept under the text of the limits, so neither may still be in it.
it.each([
  ['bound-old', copy],
  ['unbound-old', { kind: 'unbound' as const }],
])(
  'writes neither names nor seats into %s limits, and knows both of what it writes',
  async (unitId, answer) => {
    jest.spyOn(getCanonicalUnitService(), 'getById').mockResolvedValue(design);
    const read = async (saved: IUnitMaxState) =>
      (
        await reconcileAssignedUnitMaxStates(
          [{ ...unit, unitId }],
          { [unitId]: saved },
          async () => Promise.resolve(answer as never),
        )
      ).get(unitId);
    const { mechCrew: _seats, crewRole: _role, ...rest } = old(fresh);
    const saved: IUnitMaxState = { ...rest, unitId };
    const next = await read(saved);
    expect(next).toMatchObject({ crewRole: fresh.crewRole });
    expect(next).not.toHaveProperty('mechCrew');
    expect(next!.newPrice).not.toHaveProperty('spares');
    const reread = JSON.parse(JSON.stringify(next)) as IUnitMaxState;
    for (const limits of [next!, reread]) {
      expect(sparesOf(limits)).toEqual(fresh.newPrice!.spares);
      expect(mechCrewOf(limits)).toBe(fresh.mechCrew);
    }
    expect(fresh.mechCrew).toBeDefined();
    expect(await read(reread)).toBeUndefined();
  },
);
