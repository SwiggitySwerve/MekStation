/**
 * The stock guns whose back stands in the air, with how far, in
 * `mounts/hangingGuns.json`: one line per gun and seat, the worst first. Such
 * a gun is drawn whole at its table size, so it keeps no variant from being
 * clear and no body out of a pack. A gun which is not listed may not hang, and
 * a listed one may not hang farther than its line says, nor lose the armor
 * behind it: the distance is then another one, to the nearest armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { join } from 'node:path';

import type { IChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  LEVELS,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

export const HANGING_LIST = join(__dirname, 'mounts/hangingGuns.json');

/** What two runs of the same measurement may differ by, in body units. */
const NOISE = 0.02;

/** A stock gun whose back stands in the air, as gallery/gunBacks measures it.
 * The type is stated here, because one taken from there would tie every
 * reader of the list to the gallery's builders. */
export interface IHangingGun {
  /** Its instance in the loadout. */
  readonly gun: string;
  readonly seat: string;
  /** From its worst back corner straight back to the armor of its own motion
   * group or, where there is none behind it, to the nearest armor at all, in
   * body units. */
  readonly gap: number;
  /** A back corner has no armor behind it. */
  readonly open: boolean;
}

/** One gun of the list, at the worst of its variants and detail levels. */
export interface IListedHang {
  readonly body: string;
  readonly seat: string;
  readonly gun: string;
  readonly gap: number;
  readonly open: boolean;
}

export type HangingLevels = Readonly<
  Record<MountLevel, readonly IHangingGun[]>
>;

interface IHangingRow {
  readonly stockId: string;
  readonly table: Pick<IChassisHardpointTable, 'chassisId'>;
  readonly loadout: readonly Pick<IMiniatureMount, 'instanceId' | 'name'>[];
  /** Only a gallery run measures the backs. */
  readonly hanging?: HangingLevels;
}

const hangKey = ({ body, seat, gun }: Omit<IListedHang, 'gap' | 'open'>) =>
  JSON.stringify([body, seat, gun]);

const hangLine = ({ body, seat, gun, gap, open }: IListedHang) =>
  `${gap.toFixed(2)}${open ? ' open' : ''}: ${body} ${seat}, ${gun}`;

export function readHangingList(lines: readonly string[]): IListedHang[] {
  return lines.map((line) => {
    const [, gap, open, body, seat, gun] =
      /^(\d+\.\d+)( open)?: (\S+) (\S+), (.+)$/.exec(line)!;
    return { body, seat, gun, gap: Number(gap), open: !!open };
  });
}

/** The worst first, whatever order the guns were found in. */
export function formatHangingList(guns: readonly IListedHang[]): string {
  const lines = guns
    .map((hang) => ({ gap: Number(hang.gap.toFixed(2)), line: hangLine(hang) }))
    .sort((a, b) => b.gap - a.gap || (a.line < b.line ? -1 : 1))
    .map(({ line }) => line);
  return JSON.stringify(lines, null, 2) + '\n';
}

/** The hanging guns of a run against the list. */
export function hangingReport(
  rows: readonly IHangingRow[],
  listed: readonly IListedHang[],
): { failures: string[]; found: IListedHang[] } {
  const failures = new Set<string>();
  const found = new Map<
    string,
    IListedHang & {
      readonly variant: string;
      /** The variant with the greatest gap which has no armor behind it. */
      readonly bare?: { readonly variant: string; readonly gap: number };
    }
  >();
  for (const { stockId: variant, table, loadout, hanging } of rows)
    for (const level of hanging ? LEVELS : [])
      for (const { gun: id, seat, gap, open } of hanging![level]) {
        const body = table.chassisId;
        const gun = loadout.find((m) => m.instanceId === id)?.name;
        if (gun === undefined) {
          failures.add(`${body} ${variant}: hanging ${id} is no stock gun`);
          continue;
        }
        // JSON writes a distance which is no number as null.
        if (!Number.isFinite(gap)) {
          failures.add(`${body} ${variant}: ${gun} on ${seat} has no distance`);
          continue;
        }
        const key = hangKey({ body, seat, gun });
        const before = found.get(key);
        found.set(key, {
          body,
          seat,
          gun,
          gap: Math.max(gap, before?.gap ?? 0),
          open: open || !!before?.open,
          variant: before && before.gap >= gap ? before.variant : variant,
          bare:
            open && gap > (before?.bare?.gap ?? -1)
              ? { variant, gap }
              : before?.bare,
        });
      }
  const known = new Map(listed.map((hang) => [hangKey(hang), hang]));
  for (const [key, { variant, bare, ...hang }] of found) {
    const { body, seat, gun, gap } = hang;
    const line = known.get(key);
    const at = `${body} ${variant}: ${gun} on ${seat} hangs ${gap.toFixed(2)}`;
    if (!line) failures.add(at + ' and is not listed');
    else if (gap > line.gap + NOISE)
      failures.add(`${at}, farther than the listed ${line.gap.toFixed(2)}`);
    else if (bare && !line.open)
      failures.add(
        `${body} ${bare.variant}: ${gun} on ${seat} hangs ${bare.gap.toFixed(2)} with no armor behind it, which its line does not say`,
      );
  }
  return {
    failures: Array.from(failures),
    found: Array.from(found.values()).map(
      ({ variant: _, bare: __, ...hang }) => hang,
    ),
  };
}
