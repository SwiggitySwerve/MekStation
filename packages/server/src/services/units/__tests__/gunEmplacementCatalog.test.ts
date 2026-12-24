/** The shipped gun emplacements: listed when asked for, stored nowhere. */
import { createMocks } from 'node-mocks-http';

import { initializeInProcessApiDatabase } from '@/lib/campaign/fastForward/inProcessApiRouter';
import handler from '@/pages/api/units/import';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import { resetSQLiteService } from '@/services/persistence/SQLiteService';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { ForceType } from '@/types/force';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { LOOK_UP_ONLY_REFUSAL } from '@/types/unit/UnitIndex';

const family = 'gunemplacements' as const;
const catalog = new NodeCanonicalUnitService();

beforeEach(initializeInProcessApiDatabase);
afterEach(() => {
  resetForceRepository();
  resetSQLiteService();
});

it('lists all 1,035 published gun emplacements, and only when asked', () => {
  const units = catalog.getIndexSync({ family, strict: true });
  expect(units).toHaveLength(1035);
  expect(new Set(units.map(({ id }) => id)).size).toBe(1035);
  expect(
    units.every(({ unitType }) => unitType === UnitType.GUN_EMPLACEMENT),
  ).toBe(true);
  expect(
    catalog
      .getIndexSync({ family: 'all', strict: true })
      .some((unit) => unit.family === family),
  ).toBe(false);
});

it('answers the list with no Battle Value and without opening its files', async () => {
  const service = new NodeCanonicalUnitService();
  const open = jest.spyOn(service, 'getByIdSync');
  const units = await service.getIndexWithBV({ family });
  expect(units).toHaveLength(1035);
  expect(units.every(({ bv }) => bv === undefined)).toBe(true);
  expect(open).not.toHaveBeenCalled();
});

it('opens every one by its id', () => {
  for (const { id } of catalog.getIndexSync({ family }))
    expect(catalog.getByIdSync(id, { family, strict: true })).toMatchObject({
      id,
      unitType: 'Gun Emplacement',
      equipment: expect.any(Array) as unknown,
    });
});

it('refuses one as an imported file, a saved design and a force unit', async () => {
  const [{ id }] = catalog.getIndexSync({ family });
  const design = catalog.getByIdSync(id, { family })!;
  const { req, res } = createMocks({
    method: 'POST',
    body: design as unknown as Record<string, unknown>,
  });
  await handler(req as never, res as never);
  expect(res._getStatusCode()).toBe(400);
  expect(res._getJSONData()).toMatchObject({
    error: { message: LOOK_UP_ONLY_REFUSAL },
  });

  expect(
    getUnitRepository().create({
      chassis: 'Calliope',
      variant: 'Copy',
      data: design as never,
    }),
  ).toMatchObject({
    success: false,
    error: { message: LOOK_UP_ONLY_REFUSAL },
  });

  const forces = getForceRepository();
  const { id: forceId } = forces.createForce({
    name: 'Test force',
    forceType: ForceType.Lance,
  });
  const [slot] = forces.getForceById(forceId!)!.assignments;
  expect(
    forces.updateAssignment(slot.id, { unitId: `${family}:${id}` }),
  ).toMatchObject({ success: false, error: LOOK_UP_ONLY_REFUSAL });
  expect(forces.getForceById(forceId!)!.assignments[0].unitId).toBeNull();
});
