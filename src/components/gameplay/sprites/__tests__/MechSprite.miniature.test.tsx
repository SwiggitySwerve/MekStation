/**
 * MechSprite miniature art — the full-zoom body is a drawn top-down tabletop
 * piece rather than a front-on stick figure.
 *
 * Covers the visual contract the tactical map relies on:
 *   - a footprint base, grounded shadow, dark keyline pass, lit visor and a
 *     team-coloured facing marker that rotates with the body
 *   - cool (Player) versus warm (Opponent) accents, greyed when destroyed
 *   - silhouette profiles that differ by weight and, when the display name
 *     names a known chassis family, by chassis
 *   - no `id` attributes, so many tokens on one map never collide
 *   - the shadow keeps one world-space light direction at every facing
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 *        §Built-in Facing Indicator
 *        §Side Tint and Selection Ring
 */

import { render } from '@testing-library/react';
import React from 'react';

import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide } from '@/types/gameplay';

import { MechSprite } from '../MechSprite';

type TokenShape = React.ComponentProps<typeof MechSprite>['token'];

function makeToken(overrides: Partial<TokenShape> = {}): TokenShape {
  return {
    weightClass: WeightClass.MEDIUM,
    facing: Facing.North,
    side: GameSide.Player,
    isDestroyed: false,
    ...overrides,
  };
}

function renderSprite(
  overrides: Partial<TokenShape> = {},
  zoom = 1,
): SVGSVGElement {
  const { container } = render(
    <svg>
      <MechSprite token={makeToken(overrides)} zoom={zoom} />
    </svg>,
  );
  return container.querySelector('svg')!;
}

function part(svg: Element, name: string): Element | null {
  return svg.querySelector(`[data-part='${name}']`);
}

/** Hue in degrees of a `#rrggbb` colour. */
function hueOf(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function saturationOf(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return Math.max(r, g, b) - Math.min(r, g, b);
}

describe('MechSprite miniature — drawn layers', () => {
  it('draws base, shadow, keyline, hull, visor and facing marker', () => {
    const svg = renderSprite();
    const body = svg.querySelector("[data-testid='mech-sprite-body']")!;
    for (const name of [
      'base',
      'shadow',
      'keyline',
      'hull',
      'visor',
      'facing-marker',
    ]) {
      expect(body.querySelector(`[data-part='${name}']`)).not.toBeNull();
    }
  });

  it('keeps the facing marker inside the rotator, ahead of the centre', () => {
    const svg = renderSprite();
    const rotator = svg.querySelector("[data-testid='mech-sprite-rotator']")!;
    const marker = part(svg, 'facing-marker')!;
    expect(rotator.contains(marker)).toBe(true);
    const ys = (marker.getAttribute('points') ?? '')
      .trim()
      .split(/\s+/)
      .map((pair) => Number(pair.split(',')[1]));
    expect(ys.length).toBeGreaterThanOrEqual(3);
    // viewBox centre is y=100; the marker sits at the front (north) rim.
    expect(Math.max(...ys)).toBeLessThan(40);
  });

  it('draws the keyline in a dark colour under the hull', () => {
    const svg = renderSprite();
    const keyline = part(svg, 'keyline')!;
    const hull = part(svg, 'hull')!;
    const stroke = keyline.getAttribute('stroke')!;
    expect(stroke).toMatch(/^#[0-9a-f]{6}$/i);
    expect(parseInt(stroke.slice(1, 3), 16)).toBeLessThan(0x30);
    // Painted before the hull, so it reads as an outline.
    expect(
      keyline.compareDocumentPosition(hull) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('emits no id attributes, so repeated tokens cannot collide', () => {
    const { container } = render(
      <svg>
        <MechSprite token={makeToken()} />
        <MechSprite token={makeToken({ side: GameSide.Opponent })} />
      </svg>,
    );
    expect(container.querySelectorAll('[id]')).toHaveLength(0);
  });

  it('keeps the low-zoom glyph fallback free of the miniature layers', () => {
    const svg = renderSprite({}, 0.4);
    expect(svg.querySelector("[data-testid='mech-sprite-glyph']")).not.toBe(
      null,
    );
    expect(part(svg, 'hull')).toBeNull();
  });
});

describe('MechSprite miniature — team accents', () => {
  it('uses a cool accent for Player and a warm accent for Opponent', () => {
    const blue = part(renderSprite({ side: GameSide.Player }), 'team-accent')!;
    const red = part(renderSprite({ side: GameSide.Opponent }), 'team-accent')!;
    const blueHue = hueOf(blue.getAttribute('fill')!);
    const redHue = hueOf(red.getAttribute('fill')!);
    expect(blueHue).toBeGreaterThanOrEqual(185);
    expect(blueHue).toBeLessThanOrEqual(250);
    expect(redHue < 45 || redHue > 340).toBe(true);
  });

  it('tints the base rim with the team accent', () => {
    const svg = renderSprite({ side: GameSide.Opponent });
    const accent = part(svg, 'team-accent')!.getAttribute('fill');
    expect(part(svg, 'base-rim')!.getAttribute('stroke')).toBe(accent);
  });

  it('greys accents and darkens the visor when destroyed', () => {
    const svg = renderSprite({ isDestroyed: true });
    const accent = part(svg, 'team-accent')!.getAttribute('fill')!;
    expect(saturationOf(accent)).toBeLessThan(0.12);
    const visor = part(svg, 'visor')!.getAttribute('fill')!;
    expect(parseInt(visor.slice(1, 3), 16)).toBeLessThan(0x60);
  });
});

describe('MechSprite miniature — silhouette profiles', () => {
  function profileOf(overrides: Partial<TokenShape>): string | null {
    return renderSprite(overrides)
      .querySelector("[data-testid='mech-sprite-body']")!
      .getAttribute('data-mini-profile');
  }

  it.each([
    [WeightClass.LIGHT, 'scout'],
    [WeightClass.MEDIUM, 'trooper'],
    [WeightClass.HEAVY, 'brawler'],
    [WeightClass.ASSAULT, 'juggernaut'],
  ])('defaults %s weight to the %s profile', (weightClass, profile) => {
    expect(profileOf({ weightClass, name: 'Unlisted Prototype' })).toBe(
      profile,
    );
  });

  it.each([
    ['Wasp WSP-1A', WeightClass.LIGHT, 'scout'],
    ['Stinger STG-3R', WeightClass.LIGHT, 'scout'],
    ['Locust LCT-1V', WeightClass.LIGHT, 'strider'],
    ['Wolverine WVR-6R', WeightClass.MEDIUM, 'trooper'],
    ['Marauder MAD-3R', WeightClass.HEAVY, 'gunship'],
    ['Catapult CPLT-C1', WeightClass.HEAVY, 'missile-carrier'],
    ['Atlas AS7-D', WeightClass.ASSAULT, 'juggernaut'],
  ])('maps %s to the %s profile', (name, weightClass, profile) => {
    expect(profileOf({ name, weightClass })).toBe(profile);
  });

  it('keeps the weight profile for a fog-redacted name', () => {
    expect(
      profileOf({ name: 'Hidden contact', weightClass: WeightClass.HEAVY }),
    ).toBe('brawler');
  });

  it('draws arms for scouts but none for the strider', () => {
    const scout = renderSprite({
      name: 'Wasp WSP-1A',
      weightClass: WeightClass.LIGHT,
    });
    const strider = renderSprite({
      name: 'Locust LCT-1V',
      weightClass: WeightClass.LIGHT,
    });
    expect(part(scout, 'arm')).not.toBeNull();
    expect(part(strider, 'arm')).toBeNull();
    expect(part(scout, 'jump-jet')).not.toBeNull();
  });

  it('gives assault pieces pauldrons and a wider footprint than lights', () => {
    const light = renderSprite({ weightClass: WeightClass.LIGHT });
    const assault = renderSprite({ weightClass: WeightClass.ASSAULT });
    expect(part(assault, 'pauldron')).not.toBeNull();
    expect(part(light, 'pauldron')).toBeNull();
    const span = (svg: Element): number =>
      Number(
        svg
          .querySelector("[data-testid='mech-sprite-body']")!
          .getAttribute('data-mini-span'),
      );
    expect(span(assault)).toBeGreaterThan(span(light) * 1.2);
  });

  it('draws four legs for a quad and wings for a LAM', () => {
    const quad = renderSprite({ isQuad: true });
    const lam = renderSprite({ isLAM: true });
    expect(quad.querySelectorAll("[data-part='leg']")).toHaveLength(4);
    expect(part(lam, 'wing')).not.toBeNull();
    expect(part(quad, 'arm')).toBeNull();
  });
});

describe('MechSprite miniature — footprint', () => {
  /** Furthest hull vertex from the viewBox centre (100,100). */
  function reach(svg: Element): number {
    const hull = part(svg, 'hull')!;
    return Math.max(
      ...Array.from(hull.querySelectorAll('polygon')).flatMap((poly) =>
        (poly.getAttribute('points') ?? '')
          .trim()
          .split(/\s+/)
          .map((pair) => {
            const [x, y] = pair.split(',').map(Number);
            return Math.hypot(x - 100, y - 100);
          }),
      ),
    );
  }

  const weights = [
    WeightClass.LIGHT,
    WeightClass.MEDIUM,
    WeightClass.HEAVY,
    WeightClass.ASSAULT,
  ];
  const names = [
    undefined,
    'Locust LCT-1V',
    'Marauder MAD-3R',
    'Catapult CPLT-C1',
  ];

  it('keeps every piece within its base rim and fills at least half of it', () => {
    for (const weightClass of weights) {
      for (const flags of [{}, { isQuad: true }, { isLAM: true }]) {
        for (const name of names) {
          const r = reach(renderSprite({ weightClass, name, ...flags }));
          expect(r).toBeLessThanOrEqual(82);
          expect(r).toBeGreaterThanOrEqual(40);
        }
      }
    }
  });
});

describe('MechSprite miniature — grounded shadow', () => {
  /** World-space offset of the shadow after the rotator's rotation. */
  function worldShadowOffset(facing: Facing): [number, number] {
    const svg = renderSprite({ facing });
    const rotator = svg.querySelector("[data-testid='mech-sprite-rotator']")!;
    const deg = Number(rotator.getAttribute('data-rotation-deg'));
    const match = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/.exec(
      part(svg, 'shadow')!.getAttribute('transform') ?? '',
    );
    expect(match).not.toBeNull();
    const [x, y] = [Number(match![1]), Number(match![2])];
    const rad = (deg * Math.PI) / 180;
    return [
      x * Math.cos(rad) - y * Math.sin(rad),
      x * Math.sin(rad) + y * Math.cos(rad),
    ];
  }

  it('falls down-right of the piece at every facing', () => {
    const north = worldShadowOffset(Facing.North);
    expect(north[0]).toBeGreaterThan(0);
    expect(north[1]).toBeGreaterThan(0);
    for (const facing of [
      Facing.Northeast,
      Facing.Southeast,
      Facing.South,
      Facing.Southwest,
      Facing.Northwest,
    ]) {
      const [x, y] = worldShadowOffset(facing);
      expect(x).toBeCloseTo(north[0], 3);
      expect(y).toBeCloseTo(north[1], 3);
    }
  });
});
