/**
 * MechToken sprite geometry: the armor pip ring and the silhouette share one
 * sprite-viewBox → token-local scale, so every pip sits around its own unit
 * instead of hundreds of map units away.
 *
 * Both layers author their geometry in the 200-unit sprite viewBox. The
 * silhouette scales that viewBox to `MECH_SPRITE_DIAMETER`; the ring must use
 * the same factor. The expected scale is derived here from the public
 * constants, not from the implementation's own helper.
 */

import type { ArmorPipState, IMechToken } from '@/types/gameplay';

import { ArmorPipRing } from '@/components/gameplay/sprites/ArmorPipRing';
import { HEX_HEIGHT, HEX_SIZE, MECH_SPRITE_DIAMETER } from '@/constants/hexMap';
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

function renderMech(overrides: Partial<IMechToken> = {}): HTMLElement {
  const { container } = renderInSvg(
    <MechToken
      token={makeToken(overrides) as IMechToken}
      eventState={EVENT_STATE}
    />,
  );
  return container;
}

/** The ring alone: only tabletop mode draws it on a token. */
function renderRing(state: ArmorPipState): HTMLElement {
  return renderInSvg(<ArmorPipRing state={state} patternKey="u" />).container;
}

describe('MechToken — armor pip ring shares the sprite scale', () => {
  it('scales the pip ring by the same viewBox factor as the silhouette', () => {
    const body = renderMech().querySelector("[data-testid='mech-sprite-body']");
    const ring = renderRing(ALL_DESTROYED).querySelector(
      "[data-testid='armor-pip-ring']",
    );
    expect(body).not.toBeNull();
    expect(ring).not.toBeNull();
    expect(scaleOf(body!)).toBeCloseTo(EXPECTED_SCALE, 10);
    expect(scaleOf(ring!)).toBeCloseTo(scaleOf(body!), 10);
  });

  it.each([
    ['biped', ALL_DESTROYED],
    ['quad with mixed states', QUAD_STATE],
  ] as const)(
    'keeps every pip of a %s around its own unit',
    (_label, state) => {
      const distances = pipDistances(renderRing(state));
      expect(distances.length).toBeGreaterThanOrEqual(6);
      for (const d of distances) {
        // Outside the silhouette's padded body, inside the unit's own hex.
        expect(d).toBeGreaterThan(MECH_SPRITE_DIAMETER * 0.45);
        expect(d).toBeLessThanOrEqual(HEX_SIZE);
      }
    },
  );

  it('keeps the ring out of hit testing', () => {
    const ring = renderRing(QUAD_STATE).querySelector(
      "[data-testid='armor-pip-ring']",
    );
    expect(ring!.getAttribute('pointer-events')).toBe('none');
  });
});

// =============================================================================
// Flat-top hex fit — every pip, stroke included, stays inside its own hex.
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

function discGap(a: IDisc, b: IDisc): number {
  return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
}

const FIT_CASES = [
  ['biped, all destroyed (widest stroke)', ALL_DESTROYED],
  ['quad with mixed states', QUAD_STATE],
] as const;

describe('ArmorPipRing — armor pips fit the flat-top hex', () => {
  it.each(FIT_CASES)(
    'keeps every painted pip of a %s inside its own hex edges',
    (_label, state) => {
      const discs = pipDiscs(renderRing(state));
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
    (_label, state) => {
      const discs = pipDiscs(renderRing(state));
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

  it.each(FIT_CASES)('keeps the pips of a %s apart', (_label, state) => {
    const discs = pipDiscs(renderRing(state));
    discs.forEach((d, i) => {
      discs.slice(i + 1).forEach((other) => {
        expect(discGap(d, other)).toBeGreaterThanOrEqual(MIN_GAP);
      });
    });
  });

  it('keeps the biped anatomy readable: head highest, centre torso lowest, limbs mirrored', () => {
    const ring = renderRing(ALL_DESTROYED).querySelector(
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
  it('outlines the light designation with a dark halo', () => {
    const container = renderMech({ designation: 'AS7' });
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
  });
});
