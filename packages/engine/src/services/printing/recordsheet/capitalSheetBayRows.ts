/**
 * One capital sheet bay as printed rows: names with their ammunition, heat,
 * attack values and location, as MegaMekLab 62bf19360382 WeaponBayText and
 * WeaponBayInventoryEntry write them.
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getCapitalEquipmentBVFacts } from '@/utils/construction/equipmentBV/catalogLoader';
import { weaponAttackValues } from '@/utils/construction/equipmentBV/weaponAttackValues';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { itemAt } from '@/utils/indexed';

/** One sheet row, and the source mounts it stands for. */
export interface ICapitalSheetItem {
  readonly text: string;
  readonly sources: readonly number[];
}

export interface ICapitalSheetBay {
  readonly location: string;
  /** Absent when any weapon of the bay has no known heat. */
  readonly heat?: number;
  /** Short, medium, long, extreme; '' where MekStation holds no value. */
  readonly values: readonly string[];
  readonly items: readonly ICapitalSheetItem[];
}

const DASH = '—';
/** WeaponBayInventoryEntry footnote marks (InventoryEntry.java:44-47). */
export const MARKS = {
  iv: ['*', '* w/Artemis IV'],
  v: ['†', '† w/Artemis V (-1 to hit)'],
  apollo: ['‡', '‡ w/Apollo (ignore +1 to hit)'],
} as const;
/** Pairs that combine when identical (WeaponBayText.checkOpposingSide). */
const OPPOSITE: Readonly<Record<string, string>> = {
  FL: 'FR',
  AL: 'AR',
  LBS: 'RBS',
};
const ARC_LABEL: Readonly<Record<string, string>> = {
  Nose: 'NOS',
  FL: 'FLS',
  FR: 'FRS',
  AL: 'ALS',
  AR: 'ARS',
  LBS: 'LBS',
  RBS: 'RBS',
  Aft: 'AFT',
  Hull: 'HULL',
};

/** WeaponBayText.getLocWeight: a DropShip's aft side bays are its rear wing
 * bays, so they sort between the two fore sides. */
function weight(arc: string, dropShip: boolean): number {
  const order = dropShip
    ? ['Nose', 'FL', 'AL', 'FR', 'AR', 'LBS', 'RBS', 'Aft']
    : ['Nose', 'FL', 'FR', 'LBS', 'RBS', 'AL', 'AR', 'Aft'];
  const index = order.indexOf(arc);
  return index < 0 ? order.length : index;
}

export interface IWeapon {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly group?: string;
  readonly heat?: number;
  readonly link?: 'iv' | 'v' | 'apollo';
  readonly capacitor: boolean;
}
export interface IAmmo {
  readonly index: number;
  readonly name: string;
  readonly shots: number;
  readonly group?: string;
}
export interface IBay {
  readonly arc: string;
  readonly weapons: IWeapon[];
  readonly ammo: IAmmo[];
  readonly extra: number[];
  readonly capital: boolean;
}

/** Ammunition as the bay holds it, summed by type, with its source mounts. */
function tallyAmmo(ammo: readonly IAmmo[]): IAmmo[] & { sources: number[] } {
  const byName = new Map<string, IAmmo>();
  for (const bin of ammo) {
    const seen = byName.get(bin.name);
    byName.set(
      bin.name,
      seen ? { ...seen, shots: seen.shots + bin.shots } : bin,
    );
  }
  return Object.assign([...byName.values()], {
    sources: ammo.map((bin) => bin.index),
  });
}

/** WeaponBayInventoryEntry.processBay name field, one per weapon type. */
function weaponItems(bay: IBay): ICapitalSheetItem[] {
  const types = new Map<string, IWeapon[]>();
  for (const weapon of bay.weapons)
    types.set(weapon.name, [...(types.get(weapon.name) ?? []), weapon]);
  const listed = new Set<number>();
  const marked = bay.weapons.find((w) => w.link)?.link;
  const items = [...types].map(([name, weapons], row) => {
    let text = `${weapons.length} ${name}`;
    const first = itemAt(weapons, 0);
    const bins = bay.ammo.filter(
      (bin) => first.group !== undefined && bin.group === first.group,
    );
    const fresh = bins.filter((bin) => !listed.has(bin.index));
    fresh.forEach((bin) => listed.add(bin.index));
    const tally = tallyAmmo(fresh);
    const facts = getCapitalEquipmentBVFacts(first.id);
    const missile =
      facts?.isCapital && getEquipmentEntry(first.id)?.category === 'Missile';
    if (facts?.ammoType === 'AR10' && tally.length)
      text += ` (${tally.map((b) => `${b.shots} ${b.name}`).join(', ')})`;
    else if (tally.length === 1)
      text += ` (${itemAt(tally, 0).shots} ${missile ? 'missiles' : 'rounds'})`;
    else if (tally.length)
      text += ` (${tally.map((b) => `${b.shots} ${b.name}`).join(', ')})`;
    const capacitors = weapons.filter((w) => w.capacitor).length;
    if (capacitors === weapons.length) text += ' w/Capacitor';
    else if (capacitors)
      text += ` w/${capacitors} Capacitor${capacitors > 1 ? 's' : ''}`;
    if (row === 0) {
      if (marked) text += MARKS[marked][0];
      if (types.size > 1) text += ',';
    }
    return {
      text,
      sources: [...weapons.map((w) => w.index), ...tally.sources],
    };
  });
  const loose = bay.ammo.filter((bin) => !listed.has(bin.index));
  const spare = tallyAmmo(loose);
  spare.forEach((bin) =>
    items.push({
      text: `${bin.shots} rounds ${bin.name}`,
      sources: loose.filter((b) => b.name === bin.name).map((b) => b.index),
    }),
  );
  if (bay.extra.length && items[0])
    items[0] = {
      ...items[0],
      sources: [...items[0].sources, ...bay.extra],
    };
  return items;
}

/** A standard bay's attack values by range as [capital scale, standard scale]:
 * each kind of weapon is rounded to capital scale on its own. */
function standardValues(
  weapons: readonly IWeapon[],
): (readonly [number, number])[] | undefined {
  const kinds = new Map<string, IWeapon[]>();
  for (const weapon of weapons)
    kinds.set(weapon.id, [...(kinds.get(weapon.id) ?? []), weapon]);
  const totals = [0, 0, 0, 0].map((): [number, number] => [0, 0]);
  for (const [id, same] of kinds) {
    const links = same.map((weapon) => weapon.link);
    const base = weaponAttackValues(id, same.length, links);
    if (!base) return undefined;
    // A capacitor in a bay always counts as charged (AeroAVModCalculator.java:79).
    const charged = 5 * same.filter((weapon) => weapon.capacitor).length;
    base.forEach((value, range) => {
      if (value <= 0) return;
      const total = itemAt(totals, range);
      total[0] += Math.round((value + charged) / 10);
      total[1] += value + charged;
    });
  }
  return totals;
}

/** Bay heat and attack values (WeaponBayInventoryEntry.processBay). Capital
 * figures are the sum of each weapon's value; a standard bay prints its value
 * at capital scale, then the standard total. */
function bayFigures(bay: IBay): { heat?: number; values: string[] } {
  const heat = bay.weapons.every((w) => w.heat !== undefined)
    ? bay.weapons.reduce((sum, w) => sum + (w.heat ?? 0), 0)
    : undefined;
  if (!bay.capital) {
    const values = standardValues(bay.weapons)?.map(([capital, standard]) =>
      standard ? `${capital} (${Math.trunc(standard)})` : DASH,
    ) ?? ['', '', '', ''];
    return { heat, values };
  }
  const facts = bay.weapons.map((w) => getCapitalEquipmentBVFacts(w.id));
  const values = [0, 1, 2, 3].map((range) => {
    if (facts.some((f) => f?.ammoType === 'AR10')) return '*';
    if (!facts.length || facts.some((f) => !f?.damageByRange)) return '';
    const raw = facts.map((f) => f?.damageByRange?.[range] ?? 0);
    const total = raw.reduce((sum, av) => sum + av, 0);
    return total ? String(Math.trunc(total)) : DASH;
  });
  return { heat, values };
}

/** The printed location: DropShip sides are wings on an aerodyne hull, with the
 * rear bays marked (R) beside the name. */
function location(arc: string, aerodyneDropShip: boolean): string {
  if (aerodyneDropShip) {
    if (arc === 'FL' || arc === 'AL') return 'LW';
    if (arc === 'FR' || arc === 'AR') return 'RW';
  }
  return ARC_LABEL[arc] ?? arc;
}

/** One block of bays: opposite identical bays combined, then sorted. */
export function bayRows(
  bays: readonly IBay[],
  shipType: string,
  motionType: string | undefined,
): ICapitalSheetBay[] {
  const dropShip = shipType === UnitType.DROPSHIP;
  const aerodyne = dropShip && motionType === 'AERODYNE';
  const rows = bays.map((bay) => {
    const items = weaponItems(bay);
    if (aerodyne && (bay.arc === 'AL' || bay.arc === 'AR') && items[0])
      // Ahead of the comma that carries the bay on to its next weapon.
      items[0] = { ...items[0], text: items[0].text.replace(/,?$/, ' (R)$&') };
    const figures = bayFigures(bay);
    // Same weapons, ammunition and links: the order inside a bay is no part.
    const key = JSON.stringify([
      figures,
      items.map((item) => item.text.replace(/,$/, '')).sort(),
    ]);
    return { arcs: [bay.arc], key, items, ...figures };
  });
  const combined: typeof rows = [];
  for (const row of rows) {
    const twin = combined.find(
      (other) =>
        other.arcs.length === 1 &&
        other.key === row.key &&
        (OPPOSITE[itemAt(other.arcs, 0)] === row.arcs[0] ||
          OPPOSITE[itemAt(row.arcs, 0)] === other.arcs[0]),
    );
    if (!twin) {
      combined.push(row);
      continue;
    }
    twin.arcs.push(...row.arcs);
    twin.items = twin.items.map((item, i) => ({
      ...item,
      sources: [...item.sources, ...(row.items[i]?.sources ?? [])],
    }));
  }
  return combined
    .map((row) => ({
      ...row,
      arcs: [...row.arcs].sort(
        (a, b) => weight(a, dropShip) - weight(b, dropShip),
      ),
    }))
    .sort(
      (a, b) =>
        weight(itemAt(a.arcs, 0), dropShip) -
        weight(itemAt(b.arcs, 0), dropShip),
    )
    .map((row) => ({
      location: row.arcs.map((arc) => location(arc, aerodyne)).join('/'),
      heat: row.heat,
      values: row.values,
      items: row.items,
    }));
}
