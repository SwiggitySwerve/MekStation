import { createUnitStore } from '@/stores/unit/useUnitStore';
import { TechBase } from '@/types/enums/TechBase';
/** A change of tonnage changes the engine, and with it the sinks it holds. */
import { createDefaultUnitState } from '@/unit-editor/unitState';

const mountedSinks = (tonnage: number, newTonnage: number): number => {
  const store = createUnitStore(
    createDefaultUnitState({
      name: 'Sinks',
      tonnage,
      walkMP: 3,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  store.getState().setHeatSinkCount(10);
  store.getState().setTonnage(newTonnage);
  return store
    .getState()
    .equipment.filter(({ name }) => /heat sink/i.test(name)).length;
};

it('mounts only the heat sinks the new engine does not hold', () => {
  // A 225 engine holds 9 of 10, a 300 all of them.
  expect(mountedSinks(100, 75)).toBe(1);
  expect(mountedSinks(75, 100)).toBe(0);
});

it('lowers jump MP with the walk a heavier chassis can keep', () => {
  const store = createUnitStore(
    createDefaultUnitState({
      name: 'Jumper',
      tonnage: 20,
      walkMP: 8,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  store.getState().setJumpMP(8);
  store.getState().setTonnage(100);
  const { jumpMP, equipment } = store.getState();
  expect(jumpMP).toBe(5);
  expect(equipment.filter(({ name }) => /jump jet/i.test(name))).toHaveLength(
    5,
  );
});
