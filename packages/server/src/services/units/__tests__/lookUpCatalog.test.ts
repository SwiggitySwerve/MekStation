/** The shipped look-up units: listed when asked for, stored nowhere. */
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
import {
  isLookUpOnlyFamily,
  LOOK_UP_ONLY_REFUSAL,
  UNIT_FAMILIES,
} from '@/types/unit/UnitIndex';

const catalog = new NodeCanonicalUnitService();

beforeEach(initializeInProcessApiDatabase);
afterEach(() => {
  resetForceRepository();
  resetSQLiteService();
});

// Published units, those with a Battle Value, and one of them with its value.
const SHIPPED = {
  gunemplacements: [
    1035,
    UnitType.GUN_EMPLACEMENT,
    1022,
    'calliope-turret-2800-is-level-3',
    204,
  ],
  buildings: [
    106,
    UnitType.BUILDING,
    92,
    'medium-missile-gun-emplacement-3039-fusion',
    280,
  ],
  handheld: [32, UnitType.HANDHELD_WEAPON, 29, 'mml-weapon', 107],
} as const;

describe.each(UNIT_FAMILIES.filter(isLookUpOnlyFamily))('%s', (family) => {
  const [count, unitType, valued, sample, sampleBV] =
    SHIPPED[family as keyof typeof SHIPPED];

  it('lists every published one, and only when asked', () => {
    const units = catalog.getIndexSync({ family, strict: true });
    expect(units).toHaveLength(count);
    expect(new Set(units.map(({ id }) => id)).size).toBe(count);
    expect(units.every((unit) => unit.unitType === unitType)).toBe(true);
    expect(
      catalog
        .getIndexSync({ family: 'all', strict: true })
        .some((unit) => unit.family === family),
    ).toBe(false);
  });

  it('answers the list with a Battle Value for each unit whose items all have one', async () => {
    const units = await catalog.getIndexWithBV({ family });
    expect(units).toHaveLength(count);
    expect(units.filter(({ bv }) => bv !== undefined)).toHaveLength(valued);
    expect(units.find(({ id }) => id === sample)?.bv).toBe(sampleBV);
  });

  it('opens every one by its id', () => {
    for (const { id } of catalog.getIndexSync({ family }))
      expect(catalog.getByIdSync(id, { family, strict: true })).toMatchObject({
        id,
        unitType,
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
});
