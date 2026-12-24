/** Draws the star map. Everything is in CSS pixels; the caller scales for the screen. */

import {
  visibleSystems,
  type IStarmapDisplaySystem,
  type IStarmapSystemAnnotation,
  type IStarmapView,
  type StarmapDisplayProps,
} from './StarmapDisplay.model';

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
/** Half the usual distance between neighbours, so that a realm closes up. */
const TERRITORY_LY = 13;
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

  const territory = TERRITORY_LY * view.zoom;
  const shown = visibleSystems(scene.systems, view, size, territory);
  const byColor = groupByColor(shown);
  const realms = groupByColor(shown.filter(({ isAbandoned }) => !isAbandoned));

  ctx.globalAlpha = 0.16;
  fillCircles(ctx, realms, view, territory);
  ctx.globalAlpha = 1;
  drawJumpRange(ctx, scene, view);
  drawRoute(ctx, scene.route, view);
  const radius = dotRadius(view.zoom);
  fillCircles(ctx, byColor, view, radius);
  drawMarks(ctx, scene, view, radius);
  drawNames(ctx, scene, shown, view, radius);
}

function groupByColor(
  systems: readonly IStarmapDisplaySystem[],
): ReadonlyMap<string, readonly IStarmapDisplaySystem[]> {
  const groups = new Map<string, IStarmapDisplaySystem[]>();
  for (const system of systems) {
    const same = groups.get(system.color);
    if (same) same.push(system);
    else groups.set(system.color, [system]);
  }
  return groups;
}

/** One path for each colour: thousands of circles cost a few calls. */
function fillCircles(
  ctx: CanvasRenderingContext2D,
  byColor: ReadonlyMap<string, readonly IStarmapDisplaySystem[]>,
  view: IStarmapView,
  radius: number,
): void {
  for (const [color, systems] of byColor) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const { position } of systems) {
      const x = position.x * view.zoom + view.x;
      const y = position.y * view.zoom + view.y;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
  }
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

function drawRoute(
  ctx: CanvasRenderingContext2D,
  route: IStarmapScene['route'],
  view: IStarmapView,
): void {
  if (!route || route.length < 2) return;
  ctx.strokeStyle = ROUTE;
  ctx.lineWidth = 2;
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
