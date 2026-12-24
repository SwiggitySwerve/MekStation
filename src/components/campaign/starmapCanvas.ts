/** Draws the star map. Everything is in CSS pixels; the caller scales for the screen. */

import {
  visibleSystems,
  type IStarmapDisplaySystem,
  type IStarmapSystemAnnotation,
  type IStarmapView,
  type StarmapDisplayProps,
} from './StarmapDisplay.model';
import { ownerColors, type IRealm, type IRealmLoop } from './starmapRealms';

export interface IStarmapScene extends Pick<
  StarmapDisplayProps,
  | 'currentSystem'
  | 'jumpRangeLy'
  | 'route'
  | 'selectedSystem'
  | 'systemAnnotations'
> {
  /** Capitals, then the most populous first: the first names drawn keep their place. */
  readonly systems: readonly IStarmapDisplaySystem[];
  readonly hoveredSystem: string | null;
  readonly realms: readonly IRealm[];
  /** The systems one jump from the selected one. */
  readonly inJump: readonly IStarmapDisplaySystem[];
}

interface ISize {
  readonly width: number;
  readonly height: number;
}

interface IBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const FONT = 'system-ui, -apple-system, sans-serif';
const NAME_FONT = `12px ${FONT}`;
const OWNER_FONT = `10px ${FONT}`;
const TAG_FONT = `bold 11px ${FONT}`;
const BACKGROUND = '#0b1120';
const SELECTED = '#fbbf24';
const ROUTE = '#fde68a';
const JUMP_LINE = '#22d3ee';
const LAND_ALPHA = 0.3;
const STRIPE_ALPHA = 0.5;
/** Pixels of one colour in the border of a disputed system. */
const DASH = 6;
/** Pixels; a shorter side of an outline is joined with the next. */
const MIN_SIDE = 4;
/** A dot below this radius has eight corners: nobody sees them, and it is quicker. */
const SMALL_DOT = 2.5;
const OCTAGON = Array.from({ length: 7 }, (_, corner) => {
  const angle = ((corner + 1) * Math.PI) / 4;
  return [Math.cos(angle), Math.sin(angle)] as const;
});
/** A system this far off the screen may still have its dot or name on it. */
const NAME_MARGIN = 40;
const MAX_NAMES = 140;
/** Below this zoom names would hide the map, so only a few are drawn. */
const FEW_NAMES_ZOOM = 1;
const FEW_NAMES = 24;
const OWNER_ZOOM = 4;
const TONE_COLOR: Readonly<Record<IStarmapSystemAnnotation['tone'], string>> = {
  risk: '#f97316',
  warn: '#facc15',
  safe: '#22c55e',
};
const TONE_GLYPH: Readonly<Record<IStarmapSystemAnnotation['tone'], string>> = {
  risk: '!',
  warn: '^',
  safe: '+',
};

/** Radius of a system's dot in pixels. */
export function dotRadius(zoom: number): number {
  return Math.min(7, Math.max(1.6, 1.2 + zoom * 1.1));
}

export function drawStarmap(
  ctx: CanvasRenderingContext2D,
  scene: IStarmapScene,
  view: IStarmapView,
  size: ISize,
): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, size.width, size.height);

  drawRealms(ctx, scene.realms, view, size);
  drawJumpRange(ctx, scene, view);
  drawJumpLines(ctx, scene, view);
  drawRoute(ctx, scene.route, view);
  const radius = dotRadius(view.zoom);
  const shown = visibleSystems(scene.systems, view, size, NAME_MARGIN);
  drawDots(ctx, shown, view, radius);
  drawMarks(ctx, scene, view, radius);
  drawNames(ctx, scene, shown, view, radius);
}

/** Each realm's land in its colour, with its border just inside the edge. */
function drawRealms(
  ctx: CanvasRenderingContext2D,
  realms: readonly IRealm[],
  view: IStarmapView,
  size: ISize,
): void {
  const isShown = (loop: IRealmLoop): boolean =>
    loop.right * view.zoom + view.x >= 0 &&
    loop.left * view.zoom + view.x <= size.width &&
    loop.bottom * view.zoom + view.y >= 0 &&
    loop.top * view.zoom + view.y <= size.height;
  const shown = realms.flatMap((realm) => {
    const loops = realm.loops.filter(isShown);
    return loops.length > 0 ? [{ ...realm, loops }] : [];
  });

  for (const { colors, loops, stripes } of shown) {
    ctx.globalAlpha = stripes.length > 0 ? STRIPE_ALPHA : LAND_ALPHA;
    colors.forEach((color, index) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const loop of stripes[index]?.filter(isShown) ?? loops) {
        traceLoop(ctx, loop, view, 0);
      }
      ctx.fill();
    });
  }
  ctx.globalAlpha = 1;
  const width = view.zoom < 1 ? 1.25 : 2.5;
  ctx.lineWidth = width;
  for (const { colors, loops } of shown) {
    ctx.beginPath();
    // Half a line inside, so that two neighbours' borders lie side by side.
    for (const loop of loops) traceLoop(ctx, loop, view, width / 2);
    colors.forEach((color, index) => {
      if (colors.length > 1) {
        ctx.setLineDash([DASH, DASH * (colors.length - 1)]);
        ctx.lineDashOffset = -DASH * index;
      }
      ctx.strokeStyle = color;
      ctx.stroke();
    });
    if (colors.length > 1) ctx.setLineDash([]);
  }
  ctx.lineDashOffset = 0;
}

/**
 * Adds `loop` to the path, moved `inset` pixels into the realm. Corners too
 * close together to see are left out, which halves the work of an overview.
 */
function traceLoop(
  ctx: CanvasRenderingContext2D,
  { points, inward }: IRealmLoop,
  view: IStarmapView,
  inset: number,
): void {
  let lastX = Infinity;
  let lastY = Infinity;
  for (let at = 0; at < points.length; at += 2) {
    const x = points[at] * view.zoom + view.x + inward[at] * inset;
    const y = points[at + 1] * view.zoom + view.y + inward[at + 1] * inset;
    if (at === 0) ctx.moveTo(x, y);
    else if (Math.abs(x - lastX) + Math.abs(y - lastY) < MIN_SIDE) continue;
    else ctx.lineTo(x, y);
    lastX = x;
    lastY = y;
  }
  ctx.closePath();
}

/** One path for each colour: thousands of dots cost a few calls. */
function drawDots(
  ctx: CanvasRenderingContext2D,
  systems: readonly IStarmapDisplaySystem[],
  view: IStarmapView,
  radius: number,
): void {
  const byColor = new Map<string, IStarmapDisplaySystem[]>();
  for (const system of systems) {
    const same = byColor.get(system.color);
    if (same) same.push(system);
    else byColor.set(system.color, [system]);
  }
  const isSmall = radius < SMALL_DOT;
  for (const [color, same] of byColor) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const { position } of same) {
      const x = position.x * view.zoom + view.x;
      const y = position.y * view.zoom + view.y;
      ctx.moveTo(x + radius, y);
      if (isSmall) {
        for (const [dx, dy] of OCTAGON) {
          ctx.lineTo(x + dx * radius, y + dy * radius);
        }
      } else ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  for (const system of systems) drawOwnerSlices(ctx, system, view, radius);
}

/** A disputed system's dot, cut into its owners' colours. */
function drawOwnerSlices(
  ctx: CanvasRenderingContext2D,
  system: IStarmapDisplaySystem,
  view: IStarmapView,
  radius: number,
): void {
  const colors = ownerColors(system);
  if (colors.length < 2) return;
  const x = system.position.x * view.zoom + view.x;
  const y = system.position.y * view.zoom + view.y;
  const slice = (Math.PI * 2) / colors.length;
  colors.forEach((color, index) => {
    const start = index * slice - Math.PI / 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, radius, start, start + slice);
    ctx.fill();
  });
}

function drawJumpRange(
  ctx: CanvasRenderingContext2D,
  { systems, currentSystem, jumpRangeLy }: IStarmapScene,
  view: IStarmapView,
): void {
  const current = systems.find(({ id }) => id === currentSystem);
  if (!current || !jumpRangeLy) return;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  circle(ctx, current, view, jumpRangeLy * view.zoom);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawJumpLines(
  ctx: CanvasRenderingContext2D,
  { systems, selectedSystem, inJump }: IStarmapScene,
  view: IStarmapView,
): void {
  const from = systems.find(({ id }) => id === selectedSystem);
  if (!from) return;
  ctx.strokeStyle = JUMP_LINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const { position } of inJump) {
    ctx.moveTo(
      from.position.x * view.zoom + view.x,
      from.position.y * view.zoom + view.y,
    );
    ctx.lineTo(
      position.x * view.zoom + view.x,
      position.y * view.zoom + view.y,
    );
  }
  ctx.stroke();
}

function drawRoute(
  ctx: CanvasRenderingContext2D,
  route: IStarmapScene['route'],
  view: IStarmapView,
): void {
  if (!route || route.length < 2) return;
  ctx.strokeStyle = ROUTE;
  ctx.lineWidth = 3;
  ctx.beginPath();
  route.forEach((point, index) => {
    const x = point.x * view.zoom + view.x;
    const y = point.y * view.zoom + view.y;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function circle(
  ctx: CanvasRenderingContext2D,
  { position }: IStarmapDisplaySystem,
  view: IStarmapView,
  radius: number,
): void {
  ctx.beginPath();
  ctx.arc(
    position.x * view.zoom + view.x,
    position.y * view.zoom + view.y,
    radius,
    0,
    Math.PI * 2,
  );
}

function drawMarks(
  ctx: CanvasRenderingContext2D,
  { systems, currentSystem, selectedSystem, hoveredSystem }: IStarmapScene,
  view: IStarmapView,
  radius: number,
): void {
  for (const system of systems) {
    const { id } = system;
    if (id === currentSystem) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      circle(ctx, system, view, radius + 7);
      ctx.stroke();
    }
    if (id === selectedSystem || id === hoveredSystem) {
      ctx.strokeStyle = id === selectedSystem ? SELECTED : '#ffffff';
      ctx.lineWidth = id === selectedSystem ? 3 : 1.5;
      circle(ctx, system, view, radius + 3);
      ctx.stroke();
    }
  }
}

/**
 * Names, the important ones first; a name that would cover another is left
 * out. The systems the player is dealing with always have theirs.
 */
function drawNames(
  ctx: CanvasRenderingContext2D,
  scene: IStarmapScene,
  shown: readonly IStarmapDisplaySystem[],
  view: IStarmapView,
  radius: number,
): void {
  const { currentSystem, hoveredSystem, selectedSystem, systemAnnotations } =
    scene;
  const always = (id: string): boolean =>
    id === selectedSystem ||
    id === hoveredSystem ||
    id === currentSystem ||
    systemAnnotations?.[id] !== undefined;
  const limit = view.zoom < FEW_NAMES_ZOOM ? FEW_NAMES : MAX_NAMES;
  const taken: IBox[] = [];
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  for (const system of [
    ...shown.filter(({ id }) => always(id)),
    ...shown.filter(({ id }) => !always(id)),
  ]) {
    const isFixed = always(system.id);
    if (!isFixed && taken.length >= limit) break;
    const x = system.position.x * view.zoom + view.x + radius + 6;
    const y = system.position.y * view.zoom + view.y;
    const showOwner =
      system.faction !== '' && (isFixed || view.zoom >= OWNER_ZOOM);
    const tag = systemAnnotations?.[system.id];
    ctx.font = NAME_FONT;
    const box: IBox = {
      left: x - 2,
      top: y - 8,
      right: x + ctx.measureText(system.name).width + 4,
      bottom: y + 8 + (showOwner ? 12 : 0) + (tag ? 18 : 0),
    };
    if (!isFixed && taken.some((other) => overlaps(box, other))) continue;
    taken.push(box);
    outlinedText(ctx, system.name, x, y, '#e2e8f0');
    if (showOwner) {
      ctx.font = OWNER_FONT;
      outlinedText(ctx, system.faction, x, y + 13, '#a8b5c8');
    }
    if (tag) drawTag(ctx, tag, x, y + (showOwner ? 29 : 17));
  }
}

function overlaps(a: IBox, b: IBox): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function outlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  ctx.strokeStyle = BACKGROUND;
  ctx.lineWidth = 3;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawTag(
  ctx: CanvasRenderingContext2D,
  { label, tone }: IStarmapSystemAnnotation,
  x: number,
  y: number,
): void {
  const text = `${TONE_GLYPH[tone]} ${label}`;
  ctx.font = TAG_FONT;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fillRect(x - 3, y - 8, ctx.measureText(text).width + 6, 16);
  ctx.fillStyle = TONE_COLOR[tone];
  ctx.fillText(text, x, y);
}
