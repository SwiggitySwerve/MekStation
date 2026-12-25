/** A switch of tech base mode refits what the new heat sinks and engine need. */
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultUnitState } from '@/unit-editor/unitState';

const newStore = () =>
  createUnitStore(
    createDefaultUnitState({
      name: 'Modes',
      tonnage: 50,
      walkMP: 4,
      techBase: TechBase.INNER_SPHERE,
    }),
  );

const sinkIds = (store: ReturnType<typeof newStore>): string[] =>
  store
    .getState()
    .equipment.filter(({ name }) => /heat sink/i.test(name))
    .map(({ equipmentId }) => equipmentId);

it('mounts the heat sinks of the type the new mode selects', () => {
  const store = newStore();
  store.getState().setHeatSinkType(HeatSinkType.DOUBLE_IS);
  store.getState().setHeatSinkCount(12);
  const innerSphere = sinkIds(store);
  expect(innerSphere.length).toBeGreaterThan(0);

  store.getState().setTechBaseMode(TechBaseMode.CLAN);
  const switched = sinkIds(store);
  store.getState().setHeatSinkType(store.getState().heatSinkType);

  expect(switched).toEqual(sinkIds(store));
  expect(switched).not.toEqual(innerSphere);
});

it('unmounts what the engine of the new mode displaces', () => {
  const store = newStore();
  store.getState().setEngineType(EngineType.XL_IS);
  store.getState().setTechBaseMode(TechBaseMode.CLAN);
  store.getState().setEngineType(EngineType.XL_CLAN);
  // Slot 3 of a side torso is free beside a Clan XL engine, not an IS one.
  store.setState({
    equipment: [
      {
        ...store.getState().equipment[0],
        instanceId: 'side',
        equipmentId: 'medium-laser',
        name: 'Medium Laser',
        location: MechLocation.LEFT_TORSO,
        slots: [2],
      },
    ],
  });

  store.getState().setTechBaseMode(TechBaseMode.INNER_SPHERE);

  expect(store.getState().engineType).toBe(EngineType.XL_IS);
  expect(
    store.getState().equipment.find(({ instanceId }) => instanceId === 'side')
      ?.location,
  ).toBeUndefined();
});
