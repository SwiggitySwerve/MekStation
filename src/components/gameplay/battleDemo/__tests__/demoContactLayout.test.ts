/** Loss badges stay legible on a phone, inside the visible map and off the
 * figures, or are left out (the caption still states each loss).
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { IMechToken } from '@/types/gameplay';

import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { tabletopLabelModelBounds } from '@/components/gameplay/tabletop/TabletopLabels.modelBounds';
import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  demoContactPoint,
  demoLossBadges,
  type IDemoLossBadge,
  type IDemoLossFrame,
} from '../demoContactLayout';
import { demoMeleeLosses } from '../demoInspectorModel';
import { createDemoScenario } from '../scenario';
import { DEMO_TEAM_SIZES, type IDemoStep } from '../types';
import { KILL_STEP, OGRE, SCENARIO } from './demoBoard.fixture';

/** About what a 390px-wide phone shows of the whole board. */
const PHONE_SCALE = 0.55;
const ALPHA = KILL_STEP.before[0].token;
const FIGURES = KILL_STEP.before.map((unit) => unit.token);

function projectionFor(
  radius: number,
  terrain: typeof SCENARIO.terrain,
  rotation: 0 | 1 | 2 | 3 | 4 | 5 = 0,
) {
  return createTabletopProjection(
    generateHexesInRadius(radius),
    new Map(terrain.map((row) => [coordToKey(row.coordinate), row])),
    rotation,
  );
}

const PROJECTION = projectionFor(SCENARIO.radius, SCENARIO.terrain);
const NO_SPACING: ReadonlyMap<string, number> = new Map();

function frame(overrides: Partial<IDemoLossFrame> = {}): IDemoLossFrame {
  return {
    projection: PROJECTION,
    spacing: NO_SPACING,
    miniatures: new Map(),
    scale: PHONE_SCALE,
    viewport: null,
    ...overrides,
  };
}

function lossesOn(
  pairs: ReadonlyArray<readonly [IMechToken, IMechToken, number]>,
  f: IDemoLossFrame,
) {
  return pairs.map(([token, other, amount]) => ({
    token,
    amount,
    at: demoContactPoint(token, f.projection, f.spacing, f.miniatures),
    other: demoContactPoint(other, f.projection, f.spacing, f.miniatures),
  }));
}

const rectOf = (badge: IDemoLossBadge) => ({
  x: badge.centre.x - badge.halfWidth,
  y: badge.centre.y - badge.halfHeight,
  width: badge.halfWidth * 2,
  height: badge.halfHeight * 2,
});

const overlaps = (a: ReturnType<typeof rectOf>, b: ReturnType<typeof rectOf>) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

function figureRect(token: IMechToken, projection = PROJECTION) {
  const ground = projection.screen(token.position);
  const bounds = tabletopLabelModelBounds(token, projection.rotationStep);
  return {
    x: ground.x - bounds.halfWidth,
    y: ground.y + bounds.top,
    width: bounds.halfWidth * 2,
    height: bounds.bottom - bounds.top,
  };
}

describe('melee loss badge layout', () => {
  it('draws the amount at least 13 screen pixels tall at phone scale', () => {
    const f = frame();
    const [badge] = demoLossBadges(lossesOn([[OGRE, ALPHA, 17]], f), [], f);
    expect(badge.label).toBe('−17');
    expect(badge.font * PHONE_SCALE).toBeGreaterThanOrEqual(13);
    expect(badge.halfHeight * 2 * PHONE_SCALE).toBeGreaterThanOrEqual(19);
  });

  it('keeps the same screen size when the camera zooms in', () => {
    const near = frame({ scale: 2 });
    const [badge] = demoLossBadges(
      lossesOn([[OGRE, ALPHA, 17]], near),
      [],
      near,
    );
    expect(badge.font * 2).toBeCloseTo(13);
  });

  it('widens the plate for a three-digit loss so the digits stay inside', () => {
    const f = frame();
    const [two, three] = [17, 117].map(
      (amount) =>
        demoLossBadges(lossesOn([[OGRE, ALPHA, amount]], f), [], f)[0],
    );
    expect(three.label).toBe('−117');
    // Bold tabular digits at this size run about 0.6em each.
    for (const badge of [two, three])
      expect(badge.halfWidth * 2).toBeGreaterThan(
        badge.label.length * badge.font * 0.6,
      );
    expect(three.halfWidth).toBeGreaterThan(two.halfWidth);
  });

  it('moves to the other side rather than past the visible edge', () => {
    const f = frame();
    const [away] = demoLossBadges(lossesOn([[OGRE, ALPHA, 17]], f), [], f);
    const ground = PROJECTION.screen(OGRE.position);
    // The Ogre is right of the Alpha, so the preferred side is its right.
    expect(away.centre.x).toBeGreaterThan(ground.x);
    // Crop the view just past the Ogre's right edge.
    const box = figureRect(OGRE);
    const viewport = {
      x: box.x - 400,
      y: box.y - 200,
      width: 400 + box.width + 4,
      height: 600,
    };
    const cropped = frame({ viewport });
    const [flipped] = demoLossBadges(
      lossesOn([[OGRE, ALPHA, 17]], cropped),
      [],
      cropped,
    );
    expect(flipped.centre.x).toBeLessThan(ground.x);
    const r = rectOf(flipped);
    expect(r.x).toBeGreaterThanOrEqual(viewport.x);
    expect(r.x + r.width).toBeLessThanOrEqual(viewport.x + viewport.width);
    expect(r.y).toBeGreaterThanOrEqual(viewport.y);
    expect(r.y + r.height).toBeLessThanOrEqual(viewport.y + viewport.height);
  });

  it('leaves the badge out when no side fits inside the visible map', () => {
    const box = figureRect(OGRE);
    // Only the figure itself is in view, or the camera is elsewhere.
    for (const viewport of [
      { x: box.x - 2, y: box.y - 2, width: box.width + 4, height: 400 },
      { x: box.x + 2000, y: box.y, width: 400, height: 400 },
    ]) {
      const f = frame({ viewport });
      expect(demoLossBadges(lossesOn([[OGRE, ALPHA, 17]], f), [], f)).toEqual(
        [],
      );
    }
  });

  it('never covers another figure, and moves past one beside the struck unit', () => {
    const f = frame();
    const [away] = demoLossBadges(lossesOn([[OGRE, ALPHA, 17]], f), [], f);
    // Stand a bystander exactly where the preferred badge would go.
    const bystanderHex = [
      { q: OGRE.position.q + 1, r: OGRE.position.r },
      { q: OGRE.position.q + 1, r: OGRE.position.r - 1 },
      { q: OGRE.position.q, r: OGRE.position.r + 1 },
      { q: OGRE.position.q + 1, r: OGRE.position.r + 1 },
    ].find((hex) =>
      overlaps(
        figureRect({ ...OGRE, unitId: 'x', position: hex }),
        rectOf(away),
      ),
    )!;
    expect(bystanderHex).toBeDefined();
    const bystander: IMechToken = {
      ...OGRE,
      unitId: 'bystander',
      position: bystanderHex,
    };
    const [placed] = demoLossBadges(
      lossesOn([[OGRE, ALPHA, 17]], f),
      [...FIGURES, bystander],
      f,
    );
    expect(placed.centre).not.toEqual(away.centre);
    for (const token of [...FIGURES, bystander])
      expect({
        unit: token.unitId,
        hit: overlaps(rectOf(placed), figureRect(token)),
      }).toEqual({ unit: token.unitId, hit: false });
  });

  it('keeps two badges apart', () => {
    const f = frame();
    const badges = demoLossBadges(
      lossesOn(
        [
          [OGRE, ALPHA, 10],
          [ALPHA, OGRE, 4],
        ],
        f,
      ),
      FIGURES,
      f,
    );
    expect(badges.map((b) => b.unitId)).toEqual([OGRE.unitId, ALPHA.unitId]);
    expect(overlaps(rectOf(badges[0]), rectOf(badges[1]))).toBe(false);
  });

  it('keeps two badges apart when the struck units stand in one screen column', () => {
    // Zoomed far out, so each badge is taller than the row spacing.
    const f = frame({
      projection: projectionFor(SCENARIO.radius, []),
      scale: 0.25,
    });
    const upper: IMechToken = {
      ...OGRE,
      unitId: 'upper',
      position: { q: 0, r: 0 },
    };
    const lower: IMechToken = {
      ...OGRE,
      unitId: 'lower',
      position: { q: 0, r: 1 },
    };
    const badges = demoLossBadges(
      lossesOn(
        [
          [lower, upper, 10],
          [upper, lower, 4],
        ],
        f,
      ),
      [upper, lower],
      f,
    );
    expect(badges).toHaveLength(2);
    expect(overlaps(rectOf(badges[0]), rectOf(badges[1]))).toBe(false);
  });

  describe('around what the map already drew', () => {
    /** The same rect in the projected CSS pixels the map publishes. */
    const toCss = (r: ReturnType<typeof rectOf>, scale: number) => ({
      x: r.x * scale,
      y: r.y * scale,
      width: r.width * scale,
      height: r.height * scale,
    });
    const DFA = (f: IDemoLossFrame) =>
      lossesOn(
        [
          [OGRE, ALPHA, 17],
          [ALPHA, OGRE, 11],
        ],
        f,
      );

    // The phone stress red (touch-320x460): the attacker's own nameplate,
    // 82px wide, ended at the right edge of its "-11" badge, 1.7px lower.
    it.each([0.55, 1, 2])(
      'moves a badge off a name plate drawn on its preferred side at scale %f',
      (scale) => {
        const bare = frame({ scale });
        const preferred = demoLossBadges(DFA(bare), FIGURES, bare)[1];
        expect(preferred.unitId).toBe(ALPHA.unitId);
        const badge = toCss(rectOf(preferred), scale);
        const plate = {
          x: badge.x + badge.width - 82,
          y: badge.y + 1.7,
          width: 82,
          height: 20,
        };
        const f = frame({ scale, drawn: [plate] });
        const badges = demoLossBadges(DFA(f), FIGURES, f);
        expect(badges.map((b) => b.unitId)).toEqual([
          OGRE.unitId,
          ALPHA.unitId,
        ]);
        for (const placed of badges) {
          expect(overlaps(toCss(rectOf(placed), scale), plate)).toBe(false);
          for (const token of FIGURES)
            expect(overlaps(rectOf(placed), figureRect(token))).toBe(false);
        }
        expect(overlaps(rectOf(badges[0]), rectOf(badges[1]))).toBe(false);
      },
    );

    it.each([0.55, 2])(
      'is not pushed off its own figure by that figure’s published model box (scale %f)',
      (scale) => {
        const bare = frame({ scale });
        const drawn = FIGURES.map((token) => toCss(figureRect(token), scale));
        const f = frame({ scale, drawn });
        expect(demoLossBadges(DFA(f), FIGURES, f)).toEqual(
          demoLossBadges(DFA(bare), FIGURES, bare),
        );
      },
    );

    it('tries a clear corner beside a label when the four sides are occupied', () => {
      const scale = PHONE_SCALE;
      const box = toCss(figureRect(OGRE), scale);
      const drawn = [
        { x: box.x - 48, y: box.y, width: 44, height: box.height },
        { x: box.x + box.width + 1, y: box.y, width: 44, height: box.height },
        { x: box.x, y: box.y - 32, width: box.width, height: 30 },
        { x: box.x, y: box.y + box.height + 2, width: box.width, height: 30 },
      ];
      const f = frame({ scale, drawn });
      const badges = demoLossBadges(DFA(f).slice(0, 1), [OGRE], f);
      expect(badges).toHaveLength(1);
      const placed = toCss(rectOf(badges[0]), scale);
      for (const obstacle of [...drawn, box])
        expect(overlaps(placed, obstacle)).toBe(false);
    });

    it('leaves out a badge whose every spot holds a plate and keeps the other', () => {
      const scale = PHONE_SCALE;
      const drawn: ReturnType<typeof rectOf>[] = [];
      const bare = frame({ scale });
      const target = demoLossBadges(DFA(bare), FIGURES, bare)[0];
      expect(target.unitId).toBe(OGRE.unitId);
      // Occupy each spot the attacker's badge falls back to, one by one.
      for (let i = 0; i < 8; i++) {
        const f = frame({ scale, drawn });
        const own = demoLossBadges(DFA(f), FIGURES, f).find(
          (b) => b.unitId === ALPHA.unitId,
        );
        if (!own) break;
        drawn.push(toCss(rectOf(own), scale));
      }
      const f = frame({ scale, drawn });
      expect(drawn.length).toBeGreaterThan(1);
      expect(demoLossBadges(DFA(f), FIGURES, f)).toEqual([target]);
    });

    it('goes over the head only when the map published where its plates are', () => {
      // Crop the attacker's far side; the Ogre and the Bravo block the rest.
      const viewport = {
        x: figureRect(ALPHA).x - 8,
        y: -1000,
        width: 2000,
        height: 2000,
      };
      const unknown = frame({ viewport });
      expect(
        demoLossBadges(DFA(unknown), FIGURES, unknown).map((b) => b.unitId),
      ).toEqual([OGRE.unitId]);
      const known = frame({ viewport, drawn: [] });
      const over = demoLossBadges(DFA(known), FIGURES, known).find(
        (b) => b.unitId === ALPHA.unitId,
      )!;
      const head = figureRect(ALPHA);
      expect(over.centre.x).toBeCloseTo(head.x + head.width / 2);
      expect(over.centre.y + over.halfHeight).toBeLessThanOrEqual(head.y);
    });

    it('ignores drawn rects when the map has no scale yet', () => {
      const bare = frame({ scale: 0 });
      const f = frame({
        scale: 0,
        drawn: [{ x: -1e6, y: -1e6, width: 2e6, height: 2e6 }],
      });
      expect(demoLossBadges(DFA(f), FIGURES, f)).toEqual(
        demoLossBadges(DFA(bare), FIGURES, bare),
      );
    });
  });

  it.each(DEMO_TEAM_SIZES)(
    'labels every scripted melee loss at phone scale with the whole board in view (%i per side)',
    (size) => {
      const scenario = createDemoScenario(size, guidedBattleCatalog());
      const melee = scenario.steps.filter(
        (step: IDemoStep) => demoMeleeLosses(step).length > 0,
      );
      expect(melee.length).toBeGreaterThan(0);
      for (const rotation of [0, 1, 2, 3, 4, 5] as const) {
        const projection = projectionFor(
          scenario.radius,
          scenario.terrain,
          rotation,
        );
        const corners = generateHexesInRadius(scenario.radius).map(
          projection.screen,
        );
        const xs = corners.map((p) => p.x);
        const ys = corners.map((p) => p.y);
        const viewport = {
          x: Math.min(...xs) - 60,
          y: Math.min(...ys) - 120,
          width: Math.max(...xs) - Math.min(...xs) + 120,
          height: Math.max(...ys) - Math.min(...ys) + 180,
        };
        const f = frame({ projection, viewport });
        for (const step of melee) {
          const figures = step.before.map((unit) => unit.token);
          const byId = new Map(figures.map((t) => [t.unitId, t]));
          const actor = byId.get(step.actorId!)!;
          const target = byId.get(step.melee!.targetId!)!;
          const losses = demoMeleeLosses(step);
          const badges = demoLossBadges(
            lossesOn(
              losses.map((loss) =>
                loss.self
                  ? ([actor, target, loss.amount] as const)
                  : ([target, actor, loss.amount] as const),
              ),
              f,
            ),
            figures,
            f,
          );
          expect({ step: step.id, rotation, shown: badges.length }).toEqual({
            step: step.id,
            rotation,
            shown: losses.length,
          });
        }
      }
    },
  );
});
