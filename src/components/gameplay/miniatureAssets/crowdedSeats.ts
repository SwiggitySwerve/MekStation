/**
 * The one owner of the crowded-seat rule. Two seats may stand too close for
 * large guns; a seat may carry the measured size above which they do. The
 * bigger gun keeps its seat and the other one takes its own extra connection
 * point, at its table size. The guns are seated as on any body first.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  ICrowding,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';
import type { ISeatRequest } from './extraPointFit';
import type { ModuleStyle } from './weapons';

import { holds } from './extraPointFit';
import { isKnownTonnage } from './knownTonnage';
import { MountLevel } from './weaponGeometry';
import { gunExtents, type IGunSizing } from './weaponSize';

/** The limits of a table by the seat which states them. */
export type CrowdingLimits = ReadonlyMap<string, readonly ICrowding[]>;

interface ICrossSection {
  readonly width: number;
  readonly height: number;
}

/** Whether two guns, or one gun by itself, pass a limit. Both the width and
 * the height have to: otherwise the guns still pass each other. */
export function isCrowded(
  limit: ICrossSection,
  a: ICrossSection,
  b: ICrossSection = a,
): boolean {
  return (
    (a.width + b.width) / 2 > limit.width &&
    (a.height + b.height) / 2 > limit.height
  );
}

export function crowdingLimits(
  seats: readonly ISeatHardpoint[],
): CrowdingLimits {
  return new Map(
    seats.flatMap((seat) =>
      seat.crowded ? [[seat.id, seat.crowded] as const] : [],
    ),
  );
}

/** The studio model's size, so that both detail levels choose alike. */
const size = (style: ModuleStyle, sizing: IGunSizing) =>
  gunExtents(style, MountLevel.Studio, sizing);

/** Biggest first, so that the bigger gun keeps its seat. Guns which still
 * tie are drawn the same, and the one on the later seat id leaves, whatever
 * the order of the table. */
function biggestFirst(
  guns: readonly ISeatRequest[],
  at: ReadonlyMap<ISeatRequest, ISeatHardpoint>,
  sizing: IGunSizing,
): ISeatRequest[] {
  const volume = ({ style }: ISeatRequest) => {
    const box = size(style, sizing);
    return box.width * box.height * box.length;
  };
  const weight = ({ mount }: ISeatRequest) =>
    isKnownTonnage(mount.weight) ? mount.weight : 0;
  const rear = ({ mount }: ISeatRequest) => Number(!!mount.isRearMounted);
  const seatId = (gun: ISeatRequest) => at.get(gun)?.id ?? '';
  return [...guns].sort(
    (a, b) =>
      volume(b) - volume(a) ||
      a.style.localeCompare(b.style) ||
      weight(b) - weight(a) ||
      rear(a) - rear(b) ||
      seatId(a).localeCompare(seatId(b), 'en', { numeric: true }),
  );
}

/**
 * Part the guns of one location which already have their points, biggest gun
 * first. A gun which passes the limit with a gun that keeps its seat, or by
 * itself, takes the first free extra point which holds it. No other gun moves,
 * so where no point is free nothing changes. Guns on extra points and two guns
 * on one point are left alone. Returns the guns which should have left and
 * could not.
 */
export function relieve(
  guns: readonly ISeatRequest[],
  at: Map<ISeatRequest, ISeatHardpoint>,
  sizing: IGunSizing,
  limits: CrowdingLimits,
): ISeatRequest[] {
  const limitOf = (seat: ISeatHardpoint, other?: ISeatHardpoint) =>
    limits.get(seat.id)?.find((l) => l.with === other?.id) ??
    (other && limits.get(other.id)?.find((l) => l.with === seat.id));
  const count = (seat: ISeatHardpoint) =>
    [...at.values()].filter((s) => s === seat).length;
  const stay: { seat: ISeatHardpoint; box: ICrossSection }[] = [];
  const waiting: ISeatRequest[] = [];
  for (const gun of biggestFirst(guns, at, sizing)) {
    const seat = at.get(gun);
    if (!seat || seat.extraPoint || count(seat) > 1) continue;
    const box = size(gun.style, sizing);
    const alone = limitOf(seat);
    const crowded =
      (!!alone && isCrowded(alone, box)) ||
      stay.some((other) => {
        const limit = limitOf(seat, other.seat);
        return !!limit && isCrowded(limit, box, other.box);
      });
    const extra =
      crowded &&
      gun.extras.find((p) => !count(p) && holds(p, gun.style, sizing));
    if (extra) {
      at.set(gun, extra);
      continue;
    }
    if (crowded) waiting.push(gun);
    stay.push({ seat, box });
  }
  return waiting;
}
