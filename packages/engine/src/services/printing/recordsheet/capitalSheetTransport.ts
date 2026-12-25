import { transporters } from '@/lib/unit-cost/largeCraftBays';

/** getNameForRecordSheets() of each bay class (MM 48fcb2f64 common/bays/*.java,
 * MekBay.java:133, ProtoMekBay.java:164, NavalRepairFacility.java:136-147). */
const BAY_NAMES: Readonly<Record<string, readonly [string, string?]>> = {
  asfbay: ['Fighter', 'ARTS Fighter'],
  smallcraftbay: ['Small Craft', 'ARTS Small Craft'],
  mekbay: ['Mech'],
  mechbay: ['Mech'],
  protomekbay: ['ProtoMech'],
  lightvehiclebay: ['Light Vehicle'],
  heavyvehiclebay: ['Heavy Vehicle'],
  superheavyvehiclebay: ['Superheavy Vehicle'],
  infantrybay: ['Infantry'],
  battlearmorbay: ['Battle Armor'],
  cargobay: ['Cargo'],
  liquidcargobay: ['Liquid Cargo'],
  insulatedcargobay: ['Insulated Cargo'],
  refrigeratedcargobay: ['Reefer'],
  livestockcargobay: ['Livestock Cargo'],
  dropshuttlebay: ['DropShuttle Bay'],
  navalrepairpressurized: [
    'Naval Repair Facility (Pressurized)',
    'ARTS Naval Repair Facility (Pressurized)',
  ],
  navalrepairunpressurized: [
    'Naval Repair Facility Unpressurized',
    'ARTS Naval Repair Facility Unpressurized',
  ],
};

/** Lines that take a bay number but are not listed: quarters and seats answer
 * isQuarters(), and a docking collar is not a Bay (InventoryWriter.java:253-254). */
const UNLISTED = new Set([
  'crewquarters',
  'steeragequarters',
  '2ndclassquarters',
  '1stclassquarters',
  'pillionseats',
  'standardseats',
  'ejectionseats',
  'dockingcollar',
]);

/** Occupants per bay unit (InventoryWriter.getCapacity; an infantry bay's size
 * is already platoons). Flags: 1 ComStar, 2 Clan (BLKFile.java:110-112). */
function capacity(kind: string, size: number, flags: number): number {
  if (kind === 'battlearmorbay')
    return size * (flags & 2 ? 5 : flags & 1 ? 6 : 4);
  return kind === 'protomekbay' ? size * 5 : size;
}

const title = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1);

/** The sheet's "Cargo:" rows, by bay number. A missing or repeated number takes
 * the lowest unused one, so no two lines share a bay (BLKFile.java:1797-1810). */
export function capitalCargoLines(
  source: readonly string[] | undefined,
): string[] {
  const used = new Set<number>();
  const rows: { number: number; text: string }[] = [];
  for (const bay of transporters({ transporters: source })) {
    const names = BAY_NAMES[bay.kind];
    if (bay.kind === 'troopspace') continue;
    let number = Number(bay.bay || -1);
    if (!Number.isInteger(number) || number < 0 || used.has(number))
      for (number = 1; used.has(number); number++);
    used.add(number);
    if (UNLISTED.has(bay.kind)) continue;
    const name = (bay.arts && names?.[1]) || names?.[0] || title(bay.kind);
    const platoon =
      bay.kind === 'infantrybay' ? ` (${title(bay.platoon || 'foot')})` : '';
    const holds = capacity(bay.kind, bay.size, bay.flags).toLocaleString(
      'en-US',
    );
    const doors = `${bay.doors} ${bay.doors === 1 ? 'Door' : 'Doors'}`;
    rows.push({
      number,
      text: `Bay ${number}: ${name}${platoon} (${holds}) (${doors})`,
    });
  }
  return rows.sort((a, b) => a.number - b.number).map((row) => row.text);
}
