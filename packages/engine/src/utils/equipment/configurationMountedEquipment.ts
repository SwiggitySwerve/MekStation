import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

type ConfigurationMountedEquipmentDefaults = Pick<
  IMountedEquipmentInstance,
  | 'location'
  | 'slots'
  | 'isRearMounted'
  | 'linkedAmmoId'
  | 'isRemovable'
  | 'isOmniPodMounted'
>;
type ConfigurationMountedEquipmentInput = Omit<
  IMountedEquipmentInstance,
  keyof ConfigurationMountedEquipmentDefaults
> &
  Partial<Pick<IMountedEquipmentInstance, 'location' | 'slots'>>;

const CONFIGURATION_MOUNTED_EQUIPMENT_DEFAULTS: ConfigurationMountedEquipmentDefaults =
  {
    location: undefined,
    slots: undefined,
    isRearMounted: false,
    linkedAmmoId: undefined,
    isRemovable: false,
    isOmniPodMounted: false,
  };

export function createConfigurationMountedEquipment(
  input: ConfigurationMountedEquipmentInput,
): IMountedEquipmentInstance {
  return {
    ...input,
    ...CONFIGURATION_MOUNTED_EQUIPMENT_DEFAULTS,
    location: input.location,
    slots: input.slots,
  };
}

/**
 * The equipment with `count` of the build item `id`, such as a heat sink type.
 * Items already mounted stay where they are. Too many: those without a place go
 * first, then pod-mounted ones, then the last in the list. Too few: `create`
 * makes new ones without a place. Items of the other `kinds` are replaced.
 */
export function resizeConfigurationEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  id: string,
  kinds: readonly string[],
  count: number,
  create: (missing: number) => IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  const goesLater = (item: IMountedEquipmentInstance) =>
    !item.location ? 0 : item.isOmniPodMounted ? 1 : 2;
  const same = equipment.filter(({ equipmentId }) => equipmentId === id);
  const removed = new Set(
    same
      .toReversed()
      .toSorted((a, b) => goesLater(a) - goesLater(b))
      .slice(0, Math.max(0, same.length - count)),
  );
  return [
    ...equipment.filter((item) =>
      item.equipmentId === id
        ? !removed.has(item)
        : !kinds.includes(item.equipmentId),
    ),
    ...create(count - same.length),
  ];
}
