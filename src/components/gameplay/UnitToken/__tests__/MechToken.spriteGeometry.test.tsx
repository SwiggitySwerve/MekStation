/**
 * MechToken sprite geometry: the armor pip ring and the silhouette share one
 * sprite-viewBox → token-local scale, so every pip sits around its own unit
 * instead of hundreds of map units away.
 *
 * Both layers author their geometry in the 200-unit sprite viewBox. The
 * silhouette scales that viewBox to `MECH_SPRITE_DIAMETER`; the ring must use
 * the same factor. The expected scale is derived here from the public
 * constants, not from the implementation's own helper.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Armor Pip Damage Overlay
 *        §Sprite Scaling
 */

import type { ArmorPipState, IMechToken } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE, MECH_SPRITE_DIAMETER } from '@/constants/hexMap';
import { Facing, GameSide } from '@/types/gameplay';
import { SPRITE_VIEWBOX_SIZE } from '@/utils/sprites/spriteCatalog';

import { MechToken } from '../MechToken';
import { makeToken, renderInSvg } from './UnitTokenForType.test-helpers';

const EVENT_STATE = {
  destroyed: false,
  pilotHitCount: 0,
  unconscious: false,
  killed: false,
  critCount: 0,
  damageEntries: [],
} as unknown as Parameters<typeof MechToken>[0]['eventState'];

const EXPECTED_SCALE = MECH_SPRITE_DIAMETER / SPRITE_VIEWBOX_SIZE;

const QUAD_STATE: ArmorPipState = {
  archetype: 'quad',
  locations: {
    head: 'full',
    centerTorso: 'partial',
    frontLeftLeg: 'structure',
    frontRightLeg: 'destroyed',
    rearLeftLeg: 'full',
    rearRightLeg: 'full',
  },
};

/** Uniform `scale(k)` factor of an element's own transform; 1 when absent. */
function scaleOf(el: Element): number {
  const transform = el.getAttribute('transform') ?? '';
  const match = /scale\(\s*([-\d.e]+)\s*\)/.exec(transform);
  return match ? Number(match[1]) : 1;
}

/** Token-local distance of every pip from the token centre. */
function pipDistances(container: Element): number[] {
  const ring = container.querySelector("[data-testid='armor-pip-ring']");
  expect(ring).not.toBeNull();
  const k = scaleOf(ring!);
  return Array.from(ring!.querySelectorAll('circle[data-pip-state]')).map(
    (pip) =>
      Math.hypot(
        Number(pip.getAttribute('cx')),
        Number(pip.getAttribute('cy')),
      ) * k,
  );
}

function renderMech(
  overrides: Partial<IMechToken> = {},
  zoom = 1,
): HTMLElement {
  const { container } = renderInSvg(
    <MechToken
      token={makeToken(overrides) as IMechToken}
      eventState={EVENT_STATE}
      zoom={zoom}
    />,
  );
  return container;
}

describe('MechToken — armor pip ring shares the sprite scale', () => {
  it('scales the pip ring by the same viewBox factor as the silhouette', () => {
    const container = renderMech();
    const body = container.querySelector("[data-testid='mech-sprite-body']");
    const ring = container.querySelector("[data-testid='armor-pip-ring']");
    expect(body).not.toBeNull();
    expect(ring).not.toBeNull();
    expect(scaleOf(body!)).toBeCloseTo(EXPECTED_SCALE, 10);
    expect(scaleOf(ring!)).toBeCloseTo(scaleOf(body!), 10);
  });

  it.each([
    ['biped at full zoom', {}, 1],
    ['biped at simplified zoom', {}, 0.5],
    ['quad with mixed states', { isQuad: true, armorPipState: QUAD_STATE }, 1],
    ['selected, facing south', { isSelected: true, facing: Facing.South }, 1],
  ] as const)(
    'keeps every pip of a %s around its own unit',
    (_label, overrides, zoom) => {
      const distances = pipDistances(
        renderMech(overrides as Partial<IMechToken>, zoom),
      );
      expect(distances.length).toBeGreaterThanOrEqual(6);
      for (const d of distances) {
        // Outside the silhouette's padded body, inside the unit's own hex.
        expect(d).toBeGreaterThan(MECH_SPRITE_DIAMETER * 0.45);
        expect(d).toBeLessThanOrEqual(HEX_SIZE);
      }
    },
  );

  it('keeps the ring out of hit testing and outside the facing rotator', () => {
    const container = renderMech({ facing: Facing.Southeast });
    const ring = container.querySelector("[data-testid='armor-pip-ring']");
    expect(ring!.getAttribute('pointer-events')).toBe('none');
    expect(ring!.closest("[data-testid='mech-sprite-rotator']")).toBeNull();
  });
});

// =============================================================================
// Flat-top hex fit — every pip, stroke included, stays inside its own hex and
// clear of the side marker and the designation.
// =============================================================================

/** Flat-top hex: distance from centre to each edge (the inradius). */
const HEX_INRADIUS = HEX_HEIGHT / 2;

/** Minimum visible gap (map units) between a pip and anything it must clear. */
const MIN_GAP = 1;

/** Outward edge normals of a flat-top hex (top edge first, clockwise). */
const EDGE_NORMALS = [0, 60, 120, 180, 240, 300].map((deg) => {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.sin(rad), y: -Math.cos(rad) };
});

interface IDisc {
  readonly x: number;
  readonly y: number;
  /** Painted radius: circle radius plus half its stroke. */
  readonly r: number;
}

interface IBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const ALL_DESTROYED: ArmorPipState = {
  archetype: 'humanoid',
  locations: {
    head: 'destroyed',
    centerTorso: 'destroyed',
    leftTorso: 'destroyed',
    rightTorso: 'destroyed',
    leftArm: 'destroyed',
    rightArm: 'destroyed',
    leftLeg: 'destroyed',
    rightLeg: 'destroyed',
  },
};

/** Every painted pip in token-local map units. */
function pipDiscs(container: Element): IDisc[] {
  const ring = container.querySelector("[data-testid='armor-pip-ring']")!;
  const k = scaleOf(ring);
  return Array.from(ring.querySelectorAll('circle[data-pip-state]')).map(
    (pip) => ({
      x: Number(pip.getAttribute('cx')) * k,
      y: Number(pip.getAttribute('cy')) * k,
      r:
        (Number(pip.getAttribute('r')) +
          Number(pip.getAttribute('stroke-width')) / 2) *
        k,
    }),
  );
}

/** Painted bounds of the colour-blind side marker (rect or polygon). */
function sideMarkerBox(container: Element): IBox {
  const marker = container.querySelector(
    "[data-testid^='sprite-side-shape-']",
  )!;
  const half = Number(marker.getAttribute('stroke-width')) / 2;
  const points =
    marker.tagName === 'rect'
      ? [
          [Number(marker.getAttribute('x')), Number(marker.getAttribute('y'))],
          [
            Number(marker.getAttribute('x')) +
              Number(marker.getAttribute('width')),
            Number(marker.getAttribute('y')) +
              Number(marker.getAttribute('height')),
          ],
        ]
      : marker
          .getAttribute('points')!
          .trim()
          .split(/\s+/)
          .map((p) => p.split(',').map(Number));
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs) - half,
    right: Math.max(...xs) + half,
    top: Math.min(...ys) - half,
    bottom: Math.max(...ys) + half,
  };
}

/**
 * Conservative painted bounds of the centred designation. jsdom cannot
 * measure text, so the box assumes 0.7em per bold glyph and a cap height of
 * 0.75em, then adds half the halo stroke on every side.
 */
function designationBox(container: Element, text = 'AS7'): IBox {
  const label = Array.from(container.querySelectorAll('text')).find(
    (t) => t.textContent === text,
  )!;
  const fontSize = Number(label.getAttribute('font-size'));
  const halo = Number(label.getAttribute('stroke-width')) / 2;
  const baseline = Number(label.getAttribute('y'));
  const width =
    label.getAttribute('lengthAdjust') === 'spacingAndGlyphs'
      ? Number(label.getAttribute('textLength'))
      : text.length * 0.7 * fontSize;
  expect(width).toBeGreaterThan(0);
  const halfWidth = width / 2;
  return {
    left: -halfWidth - halo,
    right: halfWidth + halo,
    top: baseline - 0.75 * fontSize - halo,
    bottom: baseline + 0.2 * fontSize + halo,
  };
}

/** Gap between a disc's painted edge and a box (negative = overlap). */
function discBoxGap(d: IDisc, b: IBox): number {
  const dx = Math.max(b.left - d.x, 0, d.x - b.right);
  const dy = Math.max(b.top - d.y, 0, d.y - b.bottom);
  return Math.hypot(dx, dy) - d.r;
}

function discGap(a: IDisc, b: IDisc): number {
  return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
}

const FIT_CASES = [
  ['biped, all full', {}, 1],
  ['biped, all destroyed (widest stroke)', { armorPipState: ALL_DESTROYED }, 1],
  ['biped at simplified zoom', {}, 0.5],
  [
    'opponent quad with mixed states',
    { isQuad: true, armorPipState: QUAD_STATE, side: GameSide.Opponent },
    1,
  ],
  ['selected, facing south', { isSelected: true, facing: Facing.South }, 1],
] as const;

describe('MechToken — armor pips fit the flat-top hex', () => {
  it.each([
    ['MM3', 1.4],
    ['GDD1', 0.5],
    ['GDD1', 1.4],
  ] as const)(
    'keeps the %s label clear of a destroyed pip at zoom %s',
    (text, zoom) => {
      const container = renderMech(
        { designation: text, armorPipState: ALL_DESTROYED },
        zoom,
      );
      const label = designationBox(container, text);
      for (const disc of pipDiscs(container)) {
        expect(discBoxGap(disc, label)).toBeGreaterThanOrEqual(MIN_GAP);
      }
    },
  );

  it.each(FIT_CASES)(
    'keeps every painted pip of a %s inside its own hex edges',
    (_label, overrides, zoom) => {
      const discs = pipDiscs(
        renderMech(
          { designation: 'AS7', ...overrides } as Partial<IMechToken>,
          zoom,
        ),
      );
      expect(discs.length).toBeGreaterThanOrEqual(6);
      for (const d of discs) {
        for (const n of EDGE_NORMALS) {
          expect(d.x * n.x + d.y * n.y + d.r).toBeLessThanOrEqual(
            HEX_INRADIUS - MIN_GAP,
          );
        }
      }
    },
  );

  it.each(FIT_CASES)(
    'never touches the pips of an adjacent %s',
    (_label, overrides, zoom) => {
      const discs = pipDiscs(
        renderMech(
          { designation: 'AS7', ...overrides } as Partial<IMechToken>,
          zoom,
        ),
      );
      for (const n of EDGE_NORMALS) {
        // The neighbour across this edge sits one hex-height away.
        const neighbour = discs.map((d) => ({
          ...d,
          x: d.x + n.x * HEX_HEIGHT,
          y: d.y + n.y * HEX_HEIGHT,
        }));
        for (const a of discs) {
          for (const b of neighbour) {
            expect(discGap(a, b)).toBeGreaterThanOrEqual(2 * MIN_GAP);
          }
        }
      }
    },
  );

  it.each(FIT_CASES)(
    'leaves the side marker, the designation and every other pip of a %s clear',
    (_label, overrides, zoom) => {
      const container = renderMech(
        { designation: 'AS7', ...overrides } as Partial<IMechToken>,
        zoom,
      );
      const discs = pipDiscs(container);
      const marker = sideMarkerBox(container);
      const label = designationBox(container);
      discs.forEach((d, i) => {
        expect(discBoxGap(d, marker)).toBeGreaterThanOrEqual(MIN_GAP);
        expect(discBoxGap(d, label)).toBeGreaterThanOrEqual(MIN_GAP);
        discs.slice(i + 1).forEach((other) => {
          expect(discGap(d, other)).toBeGreaterThanOrEqual(MIN_GAP);
        });
      });
    },
  );

  it('keeps the biped anatomy readable: head highest, centre torso lowest, limbs mirrored', () => {
    const ring = renderMech({ designation: 'AS7' }).querySelector(
      "[data-testid='armor-pip-ring']",
    )!;
    const at = (name: string): { x: number; y: number } => {
      const pip = ring.querySelector(`[data-pip-location='${name}']`)!;
      return {
        x: Number(pip.getAttribute('cx')),
        y: Number(pip.getAttribute('cy')),
      };
    };
    const ys = [
      'rightArm',
      'rightTorso',
      'rightLeg',
      'leftLeg',
      'leftTorso',
      'leftArm',
    ].map((n) => at(n).y);
    expect(at('head').y).toBeLessThan(Math.min(...ys));
    expect(at('centerTorso').y).toBeGreaterThan(Math.max(...ys));
    for (const [right, left] of [
      ['rightArm', 'leftArm'],
      ['rightTorso', 'leftTorso'],
      ['rightLeg', 'leftLeg'],
    ]) {
      expect(at(left).x).toBeCloseTo(-at(right).x, 10);
      expect(at(left).y).toBeCloseTo(at(right).y, 10);
      expect(at(right).x).toBeGreaterThan(0);
    }
    expect(at('rightArm').y).toBeLessThan(at('rightTorso').y);
    expect(at('rightTorso').y).toBeLessThan(at('rightLeg').y);
  });
});

describe('MechToken — designation contrast', () => {
  it.each([0.5, 1, 1.4])(
    'outlines the light designation with a dark halo at zoom %s',
    (zoom) => {
      const container = renderMech({ designation: 'AS7' }, zoom);
      const label = Array.from(container.querySelectorAll('text')).find(
        (t) => t.textContent === 'AS7',
      )!;
      const fontSize = Number(label.getAttribute('font-size'));
      // A hairline outline vanishes on light terrain; the halo must be a
      // visible band (at least a fifth of the glyph size) painted under the
      // fill so the glyph strokes stay crisp.
      expect(Number(label.getAttribute('stroke-width'))).toBeGreaterThanOrEqual(
        0.2 * fontSize,
      );
      expect(label.getAttribute('paint-order')).toBe('stroke fill');
      expect(label.getAttribute('stroke-linejoin')).toBe('round');
    },
  );
});
