/**
 * What the star map shows and how it is looked at: the view (zoom and
 * position), which system is under the pointer, and what fits on the screen.
 * No drawing and no React here. A view turns a map position into a screen
 * position: `screen = map * zoom + offset`, in CSS pixels.
 */

interface IPoint {
  readonly x: number;
  readonly y: number;
}

interface ISize {
  readonly width: number;
  readonly height: number;
}

export interface IStarmapView extends IPoint {
  /** CSS pixels per light-year. */
  readonly zoom: number;
}

export interface IStarmapDisplaySystem {
  readonly id: string;
  readonly name: string;
  readonly position: IPoint;
  /** Name of the owner, shown under the system's name. */
  readonly faction: string;
  /** The owner's colour. */
  readonly color: string;
  /** Every owner's colour; a disputed system shows them all. */
  readonly ownerColors?: readonly string[];
  readonly population?: number;
  /** Named before every other system. */
  readonly isCapital?: boolean;
  /** Belongs to no realm, so no realm's land reaches it. */
  readonly isAbandoned?: boolean;
}

export interface IStarmapLegendEntry {
  readonly name: string;
  readonly color: string;
}

export interface IStarmapSystemAnnotation {
  readonly label: string;
  readonly tone: 'safe' | 'warn' | 'risk';
}

export interface StarmapDisplayProps {
  readonly systems: readonly IStarmapDisplaySystem[];
  readonly legend?: readonly IStarmapLegendEntry[];
  readonly selectedSystem?: string;
  /** Where the company is. "Go to Current Location" goes there. */
  readonly currentSystem?: string;
  /** Map positions of the planned journey, from departure to arrival. */
  readonly route?: readonly IPoint[];
  /**
   * Radius of one jump: a circle around the current system, and lines from the
   * selected one to every system it reaches.
   */
  readonly jumpRangeLy?: number;
  readonly systemAnnotations?: Readonly<
    Record<string, IStarmapSystemAnnotation>
  >;
  readonly onSystemClick?: (id: string) => void;
  readonly onSystemHover?: (id: string | null) => void;
  readonly className?: string;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 12;
/** One press of a zoom button or key. */
export const ZOOM_STEP = 1.4;
/** The zoom that shows one jump around a system and the names in it. */
export const LOCAL_ZOOM = 3;
const FIT_PADDING = 48;
/** Share of the systems at each edge that an overview may leave outside. */
const FIT_TRIM = 0.05;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** `view` at `zoom`, with the map point under `anchor` staying there. */
export function zoomAt(
  view: IStarmapView,
  zoom: number,
  anchor: IPoint,
): IStarmapView {
  const next = clampZoom(zoom);
  const scale = next / view.zoom;
  return {
    zoom: next,
    x: anchor.x - (anchor.x - view.x) * scale,
    y: anchor.y - (anchor.y - view.y) * scale,
  };
}

export function panBy(
  view: IStarmapView,
  dx: number,
  dy: number,
): IStarmapView {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** The view with `point` in the middle. */
export function centreOn(
  point: IPoint,
  zoom: number,
  size: ISize,
): IStarmapView {
  return {
    zoom,
    x: size.width / 2 - point.x * zoom,
    y: size.height / 2 - point.y * zoom,
  };
}

/**
 * The view that shows the bulk of `systems`: a few far outliers may stay
 * outside, or the Clan homeworlds would shrink the Inner Sphere to a spot.
 */
export function overviewOf(
  systems: readonly IStarmapDisplaySystem[],
  size: ISize,
): IStarmapView {
  if (systems.length === 0) return centreOn({ x: 0, y: 0 }, 1, size);
  return fitTo(
    systems.map(({ position }) => position),
    FIT_TRIM,
    size,
  );
}

/** The view that shows all of `route`, no closer than LOCAL_ZOOM. */
export function routeView(route: readonly IPoint[], size: ISize): IStarmapView {
  return fitTo(route, 0, size);
}

function fitTo(
  points: readonly IPoint[],
  trim: number,
  size: ISize,
): IStarmapView {
  const x = trimmedExtent(
    points.map((point) => point.x),
    trim,
  );
  const y = trimmedExtent(
    points.map((point) => point.y),
    trim,
  );
  const zoom = clampZoom(
    Math.min(
      Math.max(size.width - FIT_PADDING * 2, 1) / Math.max(x.max - x.min, 1),
      Math.max(size.height - FIT_PADDING * 2, 1) / Math.max(y.max - y.min, 1),
      LOCAL_ZOOM,
    ),
  );
  return centreOn(
    { x: (x.min + x.max) / 2, y: (y.min + y.max) / 2 },
    zoom,
    size,
  );
}

/** The range of `values` without the share `trim` at each end. */
function trimmedExtent(
  values: readonly number[],
  trim: number,
): {
  readonly min: number;
  readonly max: number;
} {
  const sorted = [...values].sort((a, b) => a - b);
  const lo = Math.floor(sorted.length * trim);
  const hi = Math.ceil(sorted.length * (1 - trim)) - 1;
  return { min: sorted[lo], max: sorted[Math.max(hi, lo)] };
}

/** The system nearest to `point` on the screen, at most `reach` pixels away. */
export function systemAt(
  systems: readonly IStarmapDisplaySystem[],
  view: IStarmapView,
  point: IPoint,
  reach: number,
): IStarmapDisplaySystem | undefined {
  let nearest: IStarmapDisplaySystem | undefined;
  let best = reach * reach;
  for (const system of systems) {
    const dx = system.position.x * view.zoom + view.x - point.x;
    const dy = system.position.y * view.zoom + view.y - point.y;
    const distance = dx * dx + dy * dy;
    if (distance <= best) {
      best = distance;
      nearest = system;
    }
  }
  return nearest;
}

/** The systems one jump of `rangeLy` from the system with this id. */
export function systemsInJump(
  systems: readonly IStarmapDisplaySystem[],
  fromId: string | undefined,
  rangeLy: number | undefined,
): readonly IStarmapDisplaySystem[] {
  const from = systems.find(({ id }) => id === fromId);
  if (!from || !rangeLy) return [];
  return systems.filter(
    ({ id, position: { x, y } }) =>
      id !== fromId &&
      Math.hypot(x - from.position.x, y - from.position.y) <= rangeLy,
  );
}

/** The systems on the screen, or within `margin` pixels of its edge. */
export function visibleSystems(
  systems: readonly IStarmapDisplaySystem[],
  view: IStarmapView,
  size: ISize,
  margin: number,
): readonly IStarmapDisplaySystem[] {
  const left = (-margin - view.x) / view.zoom;
  const right = (size.width + margin - view.x) / view.zoom;
  const top = (-margin - view.y) / view.zoom;
  const bottom = (size.height + margin - view.y) / view.zoom;
  return systems.filter(
    ({ position: { x, y } }) =>
      x >= left && x <= right && y >= top && y <= bottom,
  );
}
