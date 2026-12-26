/**
 * The WRECK badge must stay legible when a shot trace crosses the wreck.
 * SVG paints in document order, so the badge text and its contrast backing
 * must both come after the attack trace in the rendered map, while the badge
 * keeps its wreck-marker anchor and text geometry.
 */
import { effectAnchorForLocation } from '@/components/gameplay/effects/damageEffectHelpers';

import * as H from './HexMapDisplay.movementAnimation.test-helpers';

const {
  GameEventType,
  GameSide,
  HexMapDisplay,
  act,
  makeEvent,
  makeToken,
  render,
  screen,
  useAnimationQueue,
} = H;

function translateOf(element: Element): { x: number; y: number } {
  const match = /translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)/.exec(
    element.getAttribute('transform') ?? '',
  );
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 };
}

/** Sums translate() offsets from the element up to the map projection group. */
function mapPosition(
  element: Element,
  x: number,
  y: number,
): { x: number; y: number } {
  let px = x;
  let py = y;
  let node: Element | null = element;
  while (node && node.tagName.toLowerCase() !== 'svg') {
    if (node.getAttribute('data-testid') === 'map-projection-layer') break;
    const t = translateOf(node);
    px += t.x;
    py += t.y;
    node = node.parentElement;
  }
  return { x: px, y: py };
}

function paintsAfter(later: Element, earlier: Element): boolean {
  return (
    Boolean(
      earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
    ) && !earlier.contains(later)
  );
}

function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort(
    (x, y) => y - x,
  );
  return (hi + 0.05) / (lo + 0.05);
}

describe('HexMapDisplay WRECK badge above shot traces', () => {
  beforeEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  afterEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  it('paints the WRECK text and its contrast backing above the shot trace', () => {
    const attacker = makeToken({
      unitId: 'attacker',
      position: { q: 0, r: 0 },
    });
    const target = makeToken({
      unitId: 'target',
      name: 'Target',
      side: GameSide.Opponent,
      position: { q: 1, r: 0 },
    });
    const events = [
      makeEvent(
        GameEventType.AttackResolved,
        {
          attackerId: 'attacker',
          targetId: 'target',
          weaponId: 'medium-laser',
          roll: 9,
          toHitNumber: 7,
          hit: true,
          damage: 5,
          location: 'centerTorso',
          visualCategory: 'laser',
          visualSubtype: 'medium-laser',
          projectileCount: 1,
        },
        1,
      ),
      makeEvent(
        GameEventType.UnitDestroyed,
        { unitId: 'target', cause: 'damage', killerUnitId: 'attacker' },
        2,
      ),
    ];

    const map = (log: typeof events) => (
      <HexMapDisplay
        mapId="map-1"
        radius={1}
        tokens={[attacker, target]}
        events={log}
        selectedHex={null}
      />
    );
    // The shot must arrive after the battle opens, or no trace is drawn.
    const start = makeEvent(
      GameEventType.GameStarted,
      { firstSide: GameSide.Player },
      0,
    );
    const { rerender } = render(map([start]));
    rerender(map([start, ...events]));

    const trace = screen.getByTestId('attack-effect-event-attack_resolved-1');
    const marker = screen.getByTestId('wreck-marker-target');
    const badge = screen.getByTestId('wreck-badge-target');
    const backing = screen.getByTestId('wreck-badge-backing-target');

    // Visible badge: real text, not hidden by its own attributes.
    expect(badge.textContent).toBe('WRECK');
    expect(badge.getAttribute('visibility')).not.toBe('hidden');
    expect(badge.getAttribute('display')).not.toBe('none');
    expect(Number(badge.getAttribute('opacity') ?? '1')).toBe(1);

    // Paint order: the trace paints first, then backing, then text.
    expect(paintsAfter(backing, trace)).toBe(true);
    expect(paintsAfter(badge, trace)).toBe(true);
    expect(paintsAfter(badge, backing)).toBe(true);

    // Contrast: the backing is opaque enough and the text clears WCAG AA.
    const backingFill = backing.getAttribute('fill') ?? '';
    const textFill = badge.getAttribute('fill') ?? '';
    expect(backingFill).toMatch(/^#[0-9a-f]{3,6}$/i);
    expect(textFill).toMatch(/^#[0-9a-f]{3,6}$/i);
    expect(
      Number(backing.getAttribute('fill-opacity') ?? '1') *
        Number(backing.getAttribute('opacity') ?? '1'),
    ).toBeGreaterThanOrEqual(0.85);
    expect(contrastRatio(textFill, backingFill)).toBeGreaterThanOrEqual(4.5);

    // Geometry preserved: same text size and the same wreck-anchored spot.
    expect(badge.getAttribute('font-size')).toBe('9');
    expect(badge.getAttribute('text-anchor')).toBe('middle');
    const anchor = effectAnchorForLocation('wreck');
    const markerOrigin = mapPosition(marker, 0, 0);
    const badgeAt = mapPosition(
      badge,
      Number(badge.getAttribute('x')),
      Number(badge.getAttribute('y')),
    );
    expect(badgeAt.x).toBeCloseTo(markerOrigin.x + anchor.x);
    expect(badgeAt.y).toBeCloseTo(markerOrigin.y + anchor.y + 7);
  });
});
