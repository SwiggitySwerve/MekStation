/**
 * Five local stock previews on the unlabelled Warhammer casting. Keep
 * the donor hardware, empty covers and custom hardpoints unchanged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  BodyRegion,
  FACE_RIM,
  resolveLauncherLayout,
  SurfaceKind,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  cellBoreRadius,
  cellCavity,
  face,
  MIN_PITCH,
  rackShape,
  rackSleeves,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import {
  gunFactors,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  cutCapDepth,
  HardpointFacing,
  HEEL_INSET,
  isPrimarySeat,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from './stockAdjustment';
import type { IArtistStock, IMeasuredMouth } from './stockPieces';

import { matchesStockWeapons } from './stockWeapons';

const donor = 'warhammer-whm-6r',
  model = 'warhammer-primitive';
const mml = 'missile.mml.s1.r5',
  streak = 'streak.srm.s1.r2';
const rack = rackShape(parseStyle(streak)),
  wells = rackSleeves(rack);
const shortPair = ['ppc.snub.s2', 'ppc.light.s1'] as const;

const torsos: Readonly<
  Record<string, readonly [readonly ModuleStyle[], readonly ModuleStyle[]]>
> = {
  'warhammer-whm-11t': [['laser.er.s2'], [mml, 'laser.er.s2']],
  'warhammer-whm-7cs': [
    ['laser.s2', 'laser.s2'],
    ['laser.s2', 'laser.s2', streak, streak, streak],
  ],
  'warhammer-whm-7k': [
    ['laser.s2', 'pulse.s1'],
    ['laser.s2', 'pulse.s1', streak, streak],
  ],
  'warhammer-whm-7s': [
    ['pulse.s2', 'laser.s1', streak],
    ['pulse.s2', 'laser.s1', streak],
  ],
};
export const WARHAMMER_STOCK_IDS: readonly string[] = Object.keys(torsos);

type Hardware = ReturnType<IArtistStock['hardware']>;
type Table = IStockAdjustmentInput['table'];

function torsoSeat(table: Table, id: string) {
  const hits = table.hardpoints.filter((s) => s.id === id);
  if (hits.length !== 1) return;
  const [s] = hits,
    left = id.startsWith('lt-');
  if (
    !isPrimarySeat(s) ||
    s.anchor.seatId !== id ||
    s.collarFront !== 1 ||
    !s.customOnly ||
    s.allowed ||
    s.weaponLayouts ||
    s.saddle ||
    s.launcherGrade !== undefined ||
    s.group !== G.Upper ||
    s.facing !== HardpointFacing.FRONT ||
    s.location !== (left ? L.LEFT_TORSO : L.RIGHT_TORSO) ||
    s.section !== (left ? S.LEFT_TORSO : S.RIGHT_TORSO)
  )
    return;
  const { origin, forward, up } = s.anchor.rest;
  if (
    frameErrors(s.anchor.rest).length ||
    forward[1] !== 1 ||
    up[2] !== 1 ||
    origin[0] * (left ? -1 : 1) <= 0
  )
    return;
  return s;
}
function mouth(
  frame: IFrame,
  x: number,
  y: number,
  z: number,
  radius: number,
): IMeasuredMouth {
  return {
    origin: applyFrame(frame, [x, y, z]),
    direction: frame.forward,
    radius: radius * frame.scale,
  };
}

/** Roll the paired lower box about its actual armor contact. Expanding the
 * outboard 7CS rack horizontally would hit the inboard one. */
function lowerRack(
  seat: ISeatHardpoint,
  level: MountLevel,
  sizing: IGunSizing,
  scale: number,
  roll: boolean,
): Hardware {
  const rest = seat.anchor.rest;
  const frame = roll
    ? {
        ...rest,
        origin: applyFrame(rest, [0, HEEL_INSET * (1 - scale / rest.scale), 0]),
        scale,
        up: [1, 0, 0] as const,
      }
    : rest;
  const mounted = seatHardware(
    { ...seat, anchor: { ...seat.anchor, rest: frame } },
    [streak],
    level,
    sizing,
  );
  // The rack is drawn at its table size in body units, whatever the frame.
  const { across, along } = gunFactors(streak, sizing);
  const drawn = { ...frame, scale: 1 };
  const mouths = wells.map(({ x, z, radius }) =>
    mouth(
      drawn,
      x * across,
      rack.end * along,
      z * across,
      cellBoreRadius(2 * radius) * across,
    ),
  );
  return { ...mounted, slotFrames: [frame], mouths };
}

/** The MML fits a centered short row turned along the tall side. A twin
 * Streak keeps the entire rectangular frame. The bay stays; its tubes take
 * the table size, and spread past it if they must. */
function shoulder(
  seat: ISeatHardpoint,
  level: MountLevel,
  sizing: IGunSizing,
  lower?: ISeatHardpoint,
): Hardware | undefined {
  const pod = seat.podFace,
    back = seat.emptyCover;
  if (
    !pod?.cutCap ||
    pod.profile ||
    !back ||
    back.retainDoor ||
    seat.barrelFit ||
    pod.width !== back.width ||
    pod.height !== back.height ||
    !(pod.height > pod.width)
  )
    return;
  const rest = seat.anchor.rest;
  const frame = lower ? rest : { ...rest, up: [1, 0, 0] as const };
  const { front } = pod;
  const [across, down] = lower
    ? [pod.width, pod.height]
    : [pod.height, pod.width];
  const cols = lower ? 1 : 3;
  const pitch = Math.min(
    (across - 2 * FACE_RIM) / cols,
    (down - 2 * FACE_RIM) / 2,
  );
  if (!(pitch > 0)) return;
  const grid = resolveLauncherLayout({
    style: lower ? streak : mml,
    pitch,
    rim: FACE_RIM,
    length: front,
    surface: {
      kind: SurfaceKind.Face,
      region: BodyRegion.Torso,
      across,
      down,
      standOff: front,
    },
  });
  if (!grid.fits || grid.columns.count !== cols || grid.rows.count !== 2)
    return;
  const size = gunFactors(lower ? streak : mml, sizing).mouth! / frame.scale;
  const step = Math.max(pitch, size / MIN_PITCH);
  // Each return is as deep as its tube is wide, not as wide as the bay's cell.
  const deepest = cellCavity(level === MountLevel.Studio).at(-1)!.depth * size;
  if (!(deepest < cutCapDepth(front, back.depth))) return;
  const parts = sculpt(level, (f) =>
    face(
      f,
      grid.openings,
      cols,
      across,
      down,
      front,
      false,
      back.depth,
      deepest,
      size,
    ),
  );
  const mesh = transformByFrame(surfaces(parts, seat.group), frame);
  const spread = step / pitch;
  const mouths = grid.centres.map((c) =>
    mouth(frame, c.across * spread, front, -c.down * spread, size / 2),
  );
  return { supports: [], weapons: [mesh], slotFrames: [frame], mouths };
}

export function warhammerHardware(
  input: IStockAdjustmentInput,
): typeof seatHardware | undefined {
  const { referenceId, modelId, donorId, stockId, level, table, weapons } =
    input;
  if (
    referenceId !== donor ||
    modelId !== model ||
    donorId !== donor ||
    !WARHAMMER_STOCK_IDS.includes(stockId) ||
    table.chassisId !== model ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    table.configuration !== C.BIPED ||
    table.rigid
  )
    return;
  const [left, right] = torsos[stockId];
  const arms =
    stockId === 'warhammer-whm-11t' ? shortPair : (['ppc.er.s2'] as const);
  if (
    !matchesStockWeapons(weapons, [
      [L.LEFT_ARM, arms],
      [L.RIGHT_ARM, arms],
      [L.LEFT_TORSO, left],
      [L.RIGHT_TORSO, right],
    ])
  )
    return;

  const fitted = new Map<ISeatHardpoint, Hardware>();
  const style = stockId === 'warhammer-whm-11t' ? mml : streak;
  const sizing = { tonnage: input.tonnage, chassisId: table.chassisId };
  const top = torsoSeat(table, 'rt-front');
  if (!top) return;
  let lower: ISeatHardpoint | undefined;
  if (style === streak) {
    lower = torsoSeat(
      table,
      stockId === 'warhammer-whm-7s' ? 'lt-front-2' : 'rt-front-3',
    );
    if (!lower || lower.podFace || lower.barrelFit || lower.emptyCover) return;
    const { scale } = lower.anchor.rest;
    fitted.set(lower, lowerRack(lower, level, sizing, scale, false));
    if (stockId === 'warhammer-whm-7cs') {
      const outer = torsoSeat(table, 'rt-front-4');
      if (
        !outer ||
        outer.barrelFit ||
        outer.podFace ||
        outer.emptyCover ||
        outer.anchor.rest.scale >= scale ||
        outer.anchor.rest.origin[0] <= lower.anchor.rest.origin[0]
      )
        return;
      fitted.set(outer, lowerRack(outer, level, sizing, scale, true));
    }
  }
  const panel = shoulder(top, level, sizing, lower);
  if (!panel) return;
  fitted.set(top, panel);
  return (seat, styles, detail, sizing) =>
    (detail === level && styles.length === 1 && styles[0] === style
      ? fitted.get(seat)
      : undefined) ?? seatHardware(seat, styles, detail, sizing);
}
