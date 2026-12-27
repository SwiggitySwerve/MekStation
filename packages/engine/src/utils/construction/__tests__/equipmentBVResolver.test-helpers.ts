import {
  getEquipmentEntry,
  normalizeEquipmentId,
  resolveEquipmentBV,
} from '../equipmentBVResolver';

/** Each spelling, in three cases, finds the Clan record with its BV and heat. */
export function itResolvesClanNames(
  title: string,
  names: readonly string[],
  id: string,
  battleValue: number,
  heat: number,
): void {
  it.each(
    names.flatMap((name) => [name, name.toLowerCase(), name.toUpperCase()]),
  )(title, (name) => {
    expect(normalizeEquipmentId(name)).toBe(id);
    expect(getEquipmentEntry(name)).toMatchObject({
      id,
      techBase: 'CLAN',
      battleValue,
    });
    expect(resolveEquipmentBV(name)).toEqual({
      resolved: true,
      battleValue,
      heat,
    });
  });
}
