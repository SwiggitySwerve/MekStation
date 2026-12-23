/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IBattleMiniature } from '@/components/gameplay/battleMiniatures/types';

import { BattleMiniatureContext } from '@/components/gameplay/battleMiniatures/BattleMiniatureContext';
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { tabletopLabelModelBounds } from '@/components/gameplay/tabletop/TabletopLabels.modelBounds';
import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { DemoEffects } from '../DemoEffects';
import { demoShotGeometry, type IPoint } from '../demoShotGeometry';
import { createDemoScenario } from '../scenario';
import {
  DemoImpact,
  DEMO_IMPACT_PROGRESS,
  DEMO_TEAM_SIZES,
  type IDemoStep,
} from '../types';
import { testClock } from './demoBoard.fixture';
import { ASSAULT_MERGED, MERGED, prints } from './demoFigure.fixture';

// Contract (public SVG only):
// - The shooting-lock step draws one `[data-volley-shot]` per shot reviewed
//   after it, carrying `data-attacker-id`, `data-target-id` and
//   `data-weapon-id` from the shot payload. Review steps draw none.
// - Every drawn shot, in the volley summary and in a single-shot review,
//   has a `line` from the muzzle (x1, y1) to the impact (x2, y2) given by
//   demoShotGeometry, and a `[data-shot-head]` arrowhead whose transform is
//   `translate(end) rotate(deg)`, pointing from muzzle to impact.
// - Both hold with and without reduced motion once the result shows.
// - Each summary group carries one aria-hidden `[data-volley-outcome]`
//   glyph, 'hit' or 'miss' from the shot's impact.
// - Reciprocal traces sit in `[data-volley-lane]` groups translated by
//   `translate(x y)`, so their rendered midpoints are at least
//   MIN_LANE_SEPARATION world px apart across the line of fire, while the
//   underlying line keeps the exact demoShotGeometry endpoints.

const STATES = [false, true] as const;
const MIN_LANE_SEPARATION = 6;

function scenarioFor(
  size: (typeof DEMO_TEAM_SIZES)[number],
  rotation: Parameters<typeof createTabletopProjection>[2] = 0,
) {
  const scenario = createDemoScenario(size, guidedBattleCatalog());
  const projection = createTabletopProjection(
    generateHexesInRadius(scenario.radius),
    new Map(scenario.terrain.map((row) => [coordToKey(row.coordinate), row])),
    rotation,
  );
  const volleys = scenario.steps
    .filter((s) => s.lock === 'shooting')
    .map((lock) => ({
      lock,
      reviews: scenario.steps.filter(
        (s) => s.turn === lock.turn && s.shot && s.review,
      ),
    }));
  expect(volleys.length).toBeGreaterThan(0);
  return { projection, volleys };
}

function draw(
  step: IDemoStep,
  projection: ReturnType<typeof createTabletopProjection> | null,
  reducedMotion: boolean,
  progress = 1,
  miniatures: ReadonlyMap<string, IBattleMiniature> = new Map(),
) {
  const clock = testClock(progress);
  const { container } = render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        <BattleMiniatureContext.Provider value={miniatures}>
          <DemoEffects
            step={step}
            clock={clock}
            reducedMotion={reducedMotion}
          />
        </BattleMiniatureContext.Provider>
      </TabletopProjectionContext.Provider>
    </svg>,
  );
  return { container, clock };
}

const key = (attacker: string, target: string, weapon: string) =>
  [attacker, target, weapon].join(' → ');

/** Reviews whose target also fires back at the attacker in the volley. */
function reciprocal(reviews: readonly IDemoStep[]): IDemoStep[] {
  return reviews.filter((a) =>
    reviews.some(
      (b) =>
        b.shot!.payload.attackerId === a.shot!.payload.targetId &&
        b.shot!.payload.targetId === a.shot!.payload.attackerId,
    ),
  );
}

function volleyGroup(root: Element, review: IDemoStep): Element {
  const { attackerId, targetId, weaponId } = review.shot!.payload;
  const group = root.querySelector(
    `[data-volley-shot][data-attacker-id="${attackerId}"][data-target-id="${targetId}"][data-weapon-id="${weaponId}"]`,
  );
  expect({
    shot: key(attackerId, targetId, weaponId),
    drawn: Boolean(group),
  }).toEqual({ shot: key(attackerId, targetId, weaponId), drawn: true });
  return group!;
}

/** The trace's midpoint as drawn: the line's midpoint plus its lane shift. */
function renderedMidpoint(group: Element, label: string): IPoint {
  const line = group.querySelector('line')!;
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) =>
    Number(line.getAttribute(a)),
  );
  const lane = line.closest('[data-volley-lane]');
  expect({ label, lane: Boolean(lane) }).toEqual({ label, lane: true });
  const shift = lane!
    .getAttribute('transform')
    ?.match(
      /^\s*translate\(\s*(-?[\d.]+(?:e-?\d+)?)[\s,]+(-?[\d.]+(?:e-?\d+)?)\s*\)\s*$/,
    );
  expect({ label, translate: Boolean(shift) }).toEqual({
    label,
    translate: true,
  });
  return {
    x: (x1 + x2) / 2 + Number(shift![1]),
    y: (y1 + y2) / 2 + Number(shift![2]),
  };
}

function expectDirectedTrace(
  root: Element,
  origin: IPoint,
  end: IPoint,
  label: string,
) {
  const line = root.querySelector('line');
  expect({ label, line: Boolean(line) }).toEqual({ label, line: true });
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) =>
    Number(line!.getAttribute(a)),
  );
  expect(x1).toBeCloseTo(origin.x);
  expect(y1).toBeCloseTo(origin.y);
  expect(x2).toBeCloseTo(end.x);
  expect(y2).toBeCloseTo(end.y);
  const head = root.querySelector('[data-shot-head]');
  expect({ label, head: Boolean(head) }).toEqual({ label, head: true });
  const [hx, hy, angle] = head!
    .getAttribute('transform')!
    .match(/-?[\d.]+(?:e-?\d+)?/g)!
    .map(Number);
  expect(hx).toBeCloseTo(end.x);
  expect(hy).toBeCloseTo(end.y);
  const expected =
    (Math.atan2(end.y - origin.y, end.x - origin.x) * 180) / Math.PI;
  const turn = ((((angle - expected) % 360) + 540) % 360) - 180;
  expect(Math.abs(turn)).toBeLessThan(0.5);
}

describe.each(DEMO_TEAM_SIZES)('the %i-per-side volley summary', (size) => {
  const { projection, volleys } = scenarioFor(size);

  it.each(STATES)(
    'draws every shot of the settled volley once, actor to target (reduced motion %s)',
    (reducedMotion) => {
      for (const { lock, reviews } of volleys) {
        expect(reviews.length).toBeGreaterThan(1);
        const { container } = draw(lock, projection, reducedMotion);
        const drawn = Array.from(
          container.querySelectorAll('[data-volley-shot]'),
        );
        const expected = reviews.map((s) =>
          key(
            s.shot!.payload.attackerId,
            s.shot!.payload.targetId,
            s.shot!.payload.weaponId,
          ),
        );
        const keys = drawn.map((g) =>
          key(
            g.getAttribute('data-attacker-id')!,
            g.getAttribute('data-target-id')!,
            g.getAttribute('data-weapon-id')!,
          ),
        );
        // No omitted shot and no duplicate, including return fire.
        expect([...keys].sort()).toEqual([...expected].sort());
        for (const review of reviews) {
          const { attackerId, targetId, weaponId } = review.shot!.payload;
          const group = container.querySelector(
            `[data-volley-shot][data-attacker-id="${attackerId}"][data-target-id="${targetId}"][data-weapon-id="${weaponId}"]`,
          )!;
          const { origin, end } = demoShotGeometry(
            review,
            projection,
            new Map(),
          )!;
          expectDirectedTrace(
            group,
            origin,
            end,
            key(attackerId, targetId, weaponId),
          );
        }
        if (reducedMotion)
          expect(
            container.querySelector(
              '[data-demo-flight], [data-projectile], [data-spark], [data-shockwave]',
            ),
          ).toBeNull();
      }
    },
  );

  it.each(STATES)(
    'marks each summary trace with its hit or miss glyph (reduced motion %s)',
    (reducedMotion) => {
      for (const { lock, reviews } of volleys) {
        const { container } = draw(lock, projection, reducedMotion);
        for (const review of reviews) {
          const group = volleyGroup(container, review);
          const glyphs = Array.from(
            group.querySelectorAll('[data-volley-outcome]'),
          ).map((g) => ({
            outcome: g.getAttribute('data-volley-outcome'),
            hidden: g.closest('[aria-hidden="true"]') !== null,
          }));
          const outcome =
            review.shot!.impact === DemoImpact.Miss ? 'miss' : 'hit';
          expect({ step: review.id, glyphs }).toEqual({
            step: review.id,
            glyphs: [{ outcome, hidden: true }],
          });
        }
      }
    },
  );

  it('separates reciprocal fire into opposite directions', () => {
    for (const { lock, reviews } of volleys) {
      const { container } = draw(lock, projection, true);
      for (const review of reciprocal(reviews)) {
        const { attackerId, targetId } = review.shot!.payload;
        const vector = (from: string, to: string) => {
          const line = container.querySelector(
            `[data-volley-shot][data-attacker-id="${from}"][data-target-id="${to}"] line`,
          )!;
          const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) =>
            Number(line.getAttribute(a)),
          );
          return [x2 - x1, y2 - y1] as const;
        };
        const [ox, oy] = vector(attackerId, targetId);
        const [bx, by] = vector(targetId, attackerId);
        // Return fire is its own trace, pointing back at the shooter.
        expect(ox * bx + oy * by).toBeLessThan(0);
      }
    }
  });

  it.each(STATES)(
    'keeps a directed trace on each reviewed shot after impact and draws no summary there (reduced motion %s)',
    (reducedMotion) => {
      for (const { reviews } of volleys)
        for (const review of reviews) {
          const { container, clock } = draw(review, projection, reducedMotion);
          const { origin, end } = demoShotGeometry(
            review,
            projection,
            new Map(),
          )!;
          for (const progress of [DEMO_IMPACT_PROGRESS, 0.8, 1]) {
            clock.set(progress);
            const trace = container.querySelector('[data-shot-trace]');
            expect({
              step: review.id,
              progress,
              trace: Boolean(trace),
            }).toEqual({ step: review.id, progress, trace: true });
            expectDirectedTrace(trace!, origin, end, review.id);
          }
          expect(container.querySelector('[data-volley-shot]')).toBeNull();
        }
    },
  );
});

it('demonstrates reciprocal fire in at least one formation', () => {
  const pairs = DEMO_TEAM_SIZES.flatMap((size) =>
    scenarioFor(size).volleys.flatMap(({ reviews }) => reciprocal(reviews)),
  );
  expect(pairs.length).toBeGreaterThan(0);
});

// Review 476 (guide volley.png): in the 1-on-1 the two return-fire traces
// overlap on one line and read as a single shot.
it.each(STATES)(
  'offsets 1-on-1 reciprocal traces into visible lanes with exact geometry, no projection (reduced motion %s)',
  (reducedMotion) => {
    const { volleys } = scenarioFor(1);
    let compared = 0;
    for (const { lock, reviews } of volleys) {
      const { container } = draw(lock, null, reducedMotion);
      const pairs = reciprocal(reviews);
      for (const a of pairs) {
        const { attackerId, targetId } = a.shot!.payload;
        const aGroup = volleyGroup(container, a);
        const geometry = demoShotGeometry(a, null, new Map())!;
        expectDirectedTrace(aGroup, geometry.origin, geometry.end, a.id);
        const dx = geometry.end.x - geometry.origin.x;
        const dy = geometry.end.y - geometry.origin.y;
        const length = Math.hypot(dx, dy);
        const normal = { x: -dy / length, y: dx / length };
        const aMid = renderedMidpoint(aGroup, a.id);
        for (const b of pairs.filter(
          (r) =>
            r.shot!.payload.attackerId === targetId &&
            r.shot!.payload.targetId === attackerId,
        )) {
          const bMid = renderedMidpoint(volleyGroup(container, b), b.id);
          const separation = Math.abs(
            (bMid.x - aMid.x) * normal.x + (bMid.y - aMid.y) * normal.y,
          );
          expect({
            pair: [a.id, b.id],
            visible: separation >= MIN_LANE_SEPARATION,
          }).toEqual({ pair: [a.id, b.id], visible: true });
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(0);
  },
);

/** Every unit in the step wears the synthetic artist print. */
function printsFor(
  step: IDemoStep,
  parts: typeof MERGED,
): ReadonlyMap<string, IBattleMiniature> {
  return prints(
    Object.fromEntries(step.before.map(({ token }) => [token.unitId, parts])),
  );
}

const PRINTS = { none: null, medium: MERGED, assault: ASSAULT_MERGED } as const;

describe('visible volley results', () => {
  it.each(
    DEMO_TEAM_SIZES.flatMap((size) =>
      (['none', 'medium', 'assault'] as const).map(
        (print) => [size, print] as const,
      ),
    ),
  )(
    'separates every result marker under all headings with %i per side (%s prints)',
    (size, print) => {
      for (const angle of [0, 1, 2, 3, 4, 5] as const) {
        const { projection, volleys } = scenarioFor(size, angle);
        for (const { lock } of volleys) {
          const parts = PRINTS[print];
          const fitted = parts
            ? printsFor(lock, parts)
            : new Map<string, IBattleMiniature>();
          const { container } = draw(lock, projection, true, 1, fitted);
          const points: IPoint[] = [];
          for (const mark of container.querySelectorAll(
            '[data-volley-outcome]',
          )) {
            let x = 0,
              y = 0;
            for (
              let node: Element | null = mark;
              node && !node.hasAttribute('data-demo-effects');
              node = node.parentElement
            ) {
              const transform = node.getAttribute('transform');
              if (!transform) continue;
              const move = transform.match(
                /^translate\(\s*([^,\s]+)[,\s]+([^,\s)]+)\s*\)$/,
              );
              expect(move).not.toBeNull();
              x += Number(move![1]);
              y += Number(move![2]);
            }
            for (const prior of points) {
              expect(
                Math.hypot(x - prior.x, y - prior.y),
              ).toBeGreaterThanOrEqual(22);
            }
            for (const { token } of lock.before) {
              const base = projection.screen(token.position);
              const box = tabletopLabelModelBounds(
                token,
                angle,
                fitted.get(token.unitId)?.parts,
              );
              const gap = Math.max(
                Math.abs(x - base.x) - box.halfWidth,
                base.y + box.top - y,
                y - base.y - box.bottom,
              );
              expect(gap).toBeGreaterThanOrEqual(11);
            }
            points.push({ x, y });
          }
          expect(points).toHaveLength(lock.volley!.length);
        }
      }
    },
  );
});
