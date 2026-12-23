/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import { render } from '@testing-library/react';
import React from 'react';

import type { IBattleMiniature } from '@/components/gameplay/battleMiniatures/types';
import type { IMechPart } from '@/components/gameplay/tabletop/mechKitParts';
import type {
  AttackVisualCategory,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { BattleMiniatureContext } from '@/components/gameplay/battleMiniatures/BattleMiniatureContext';
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import {
  TabletopFootprintsContext,
  TabletopProjectionContext,
  TabletopScaleContext,
  TabletopVisibleRectContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  projectTabletopVertex,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { tabletopLabelModelBounds } from '@/components/gameplay/tabletop/TabletopLabels.modelBounds';
import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { GamePhase } from '@/types/gameplay';
import { resolveWeaponEffect } from '@/utils/effects/weaponEffectMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { DemoEffects, DemoLossBadges } from '../DemoEffects';
import { demoShotGeometry } from '../demoShotGeometry';
import { createDemoScenario } from '../scenario';
import {
  DEMO_IMPACT_PROGRESS,
  DEMO_TEAM_SIZES,
  DemoImpact,
  type IDemoStep,
} from '../types';
import { KILL_STEP, OGRE, SCENARIO, testClock } from './demoBoard.fixture';
import {
  ASSAULT_MERGED,
  ASSAULT_SEGMENTED,
  MERGED,
  MUZZLE_FACE,
  paintedOffset,
  prints,
  SEGMENTED,
} from './demoFigure.fixture';

/** The tactical marker's plate, painted 4 units above the plinth. */
const MARKER = projectTabletopVertex(0, 0, 4, 0);

function shot(
  impact: DemoImpact,
  visualCategory: AttackVisualCategory = 'laser',
): IDemoStep {
  const hit = impact !== DemoImpact.Miss;
  return {
    ...KILL_STEP,
    shot: {
      impact,
      weaponName: 'Example',
      payload: {
        attackerId: 'alpha',
        targetId: OGRE.unitId,
        weaponId: 'example',
        visualCategory,
        projectileCount: visualCategory === 'missile' ? 6 : 1,
        toHitNumber: 8,
        roll: hit ? 9 : 5,
        hit,
        damage: hit ? 10 : 0,
      },
    },
  };
}

function draw(
  step: IDemoStep,
  reducedMotion = false,
  rotation: MapIsometricRotationStep = 0,
  miniatures: ReadonlyMap<string, IBattleMiniature> = new Map(),
) {
  const clock = testClock(0.32);
  const projection = createTabletopProjection(
    generateHexesInRadius(SCENARIO.radius),
    new Map(SCENARIO.terrain.map((row) => [coordToKey(row.coordinate), row])),
    rotation,
  );
  const { container } = render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        <BattleMiniatureContext.Provider value={miniatures}>
          <DemoEffects
            step={step}
            clock={clock}
            reducedMotion={reducedMotion}
          />
          <DemoLossBadges step={step} clock={clock} />
        </BattleMiniatureContext.Provider>
      </TabletopProjectionContext.Provider>
    </svg>,
  );
  return { container, clock, projection };
}

describe('the scripted battle effect layer', () => {
  it.each(['laser', 'energy', 'ballistic', 'missile'] as const)(
    'draws %s in flight from the shared effect descriptor',
    (kind) => {
      const step = shot(DemoImpact.Armor, kind);
      const descriptor = resolveWeaponEffect(step.shot!.payload);
      const { container, clock } = draw(step);
      const effect = container.querySelector('[data-demo-flight]');
      expect(effect).toHaveAttribute('data-demo-flight', kind);
      expect(
        effect?.querySelector('[stroke="' + descriptor.color + '"]'),
      ).toBeTruthy();
      expect(effect?.querySelectorAll('[data-projectile]')).toHaveLength(
        descriptor.projectileCount,
      );
      expect(container.querySelector('[data-demo-impact]')).toBeNull();
      const frame = container.innerHTML;
      clock.set(0.39);
      expect(container.innerHTML).not.toEqual(frame);
      clock.set(0.32);
      expect(container.innerHTML).toEqual(frame);
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
      expect(
        container.querySelector('animate,animateTransform,style'),
      ).toBeNull();
      clock.set(1);
      expect(
        container.querySelector('[data-demo-flight], [data-demo-impact]'),
      ).toBeNull();
    },
  );

  it.each([DemoImpact.Armor, DemoImpact.Internal, DemoImpact.Engine])(
    'crosses %s at the same instant as the unit result and undoes it on rewind',
    (impact) => {
      const { container, clock } = draw(shot(impact));
      clock.set(DEMO_IMPACT_PROGRESS - 0.0001);
      expect(container.querySelector('[data-demo-impact]')).toBeNull();
      clock.set(DEMO_IMPACT_PROGRESS);
      expect(container.querySelector('[data-demo-impact]')).toHaveAttribute(
        'data-demo-impact',
        impact,
      );
      clock.set(0.61);
      const burst = container.querySelector('[data-demo-impact]')!;
      expect(Boolean(burst.querySelector('[data-discharge]'))).toBe(
        impact === DemoImpact.Internal,
      );
      expect(Boolean(burst.querySelector('[data-shockwave]'))).toBe(
        impact === DemoImpact.Engine,
      );
      expect(burst.querySelectorAll('[data-spark]').length).toBeGreaterThan(4);
      const frame = container.innerHTML;
      clock.set(0.2);
      expect(container.querySelector('[data-demo-impact]')).toBeNull();
      clock.set(0.61);
      expect(container.innerHTML).toEqual(frame);
    },
  );

  const impactAt = (container: Element) => {
    const transform = container
      .querySelector('[data-demo-effects] [data-demo-impact]')!
      .getAttribute('transform')!;
    const [x, y] = transform.match(/-?[\d.]+/g)!.map(Number);
    return { x, y };
  };

  it.each([0, 1, 2, 4] as const)(
    'plants the impact on the raised tactical marker in camera position %i',
    (rotation) => {
      const { container, clock, projection } = draw(
        shot(DemoImpact.Armor),
        false,
        rotation,
      );
      clock.set(0.51);
      const group = container.querySelector('[data-demo-effects]')!;
      expect(group).toHaveAttribute('transform', projection.upright);
      expect(group).toHaveAttribute('pointer-events', 'none');
      expect(group).toHaveAttribute('aria-hidden', 'true');
      // No artist print is loaded, so the unit is drawn, and hit, as the
      // marker on its two-level tile; no procedural torso exists.
      const ground = projection.screen(OGRE.position);
      const { x, y } = impactAt(container);
      expect(x).toBeCloseTo(ground.x + MARKER.x);
      expect(y).toBeCloseTo(ground.y + MARKER.y);
    },
  );

  it.each([0, 1, 2, 4] as const)(
    'plants the impact on the fitted print’s centre torso in camera position %i',
    (rotation) => {
      const { container, clock, projection } = draw(
        shot(DemoImpact.Armor),
        false,
        rotation,
        prints({ [OGRE.unitId]: SEGMENTED }),
      );
      clock.set(0.51);
      const ground = projection.screen(OGRE.position);
      const torso = paintedOffset(SEGMENTED, OGRE, rotation, 'torso');
      const { x, y } = impactAt(container);
      expect(x).toBeCloseTo(ground.x + torso.x);
      expect(y).toBeCloseTo(ground.y + torso.y);
    },
  );

  it('fires from the fitted muzzle into the indicated limb, and plate to plate without prints', () => {
    const base = shot(DemoImpact.Internal);
    const step = {
      ...base,
      shot: {
        ...base.shot!,
        payload: { ...base.shot!.payload, location: 'left_arm' },
      },
    };
    const alpha = step.before.find((u) => u.token.unitId === 'alpha')!.token;
    const { projection } = draw(step, false, 2);
    const miniatures = prints({ alpha: MERGED, [OGRE.unitId]: SEGMENTED });
    const fitted = demoShotGeometry(
      step,
      projection,
      new Map(),
      step.shot,
      miniatures,
    )!;
    const from = projection.screen(alpha.position);
    const to = projection.screen(OGRE.position);
    const muzzle = paintedOffset(MERGED, alpha, 2, 'gun', MUZZLE_FACE);
    const arm = paintedOffset(SEGMENTED, OGRE, 2, 'arm-l');
    expect(fitted.origin.x).toBeCloseTo(from.x + muzzle.x);
    expect(fitted.origin.y).toBeCloseTo(from.y + muzzle.y);
    expect(fitted.end.x).toBeCloseTo(to.x + arm.x);
    expect(fitted.end.y).toBeCloseTo(to.y + arm.y);

    const marked = demoShotGeometry(step, projection, new Map())!;
    expect(marked.origin.x).toBeCloseTo(from.x + MARKER.x);
    expect(marked.origin.y).toBeCloseTo(from.y + MARKER.y);
    expect(marked.end.x).toBeCloseTo(to.x + MARKER.x);
    expect(marked.end.y).toBeCloseTo(to.y + MARKER.y);
  });

  it('shows the hit count in the actual paths of a partial salvo after a camera turn', () => {
    const base = shot(DemoImpact.Armor, 'missile');
    const step = {
      ...base,
      shot: {
        ...base.shot!,
        payload: {
          ...base.shot!.payload,
          projectileCount: 10,
          hitProjectiles: 4,
        },
      },
    };
    const { container, projection, clock } = draw(step, false, 1);
    const geometry = demoShotGeometry(step, projection, new Map())!;
    const nodes = () =>
      Array.from(container.querySelectorAll('[data-projectile] circle'));
    expect(nodes()).toHaveLength(10);
    const arrivals = new Set<string>();
    const misses = new Set<string>();
    for (let fraction = 0.46; fraction < 0.74; fraction += 0.01) {
      clock.set(fraction);
      for (const dot of nodes()) {
        const id = dot
          .closest('[data-projectile]')!
          .getAttribute('data-projectile')!;
        const x = Number(dot.getAttribute('cx')),
          y = Number(dot.getAttribute('cy'));
        if (Math.hypot(x - geometry.end.x, y - geometry.end.y) < 0.1)
          arrivals.add(id);
        if (
          (x - geometry.end.x) * (geometry.end.x - geometry.origin.x) +
            (y - geometry.end.y) * (geometry.end.y - geometry.origin.y) >
            0 &&
          Math.hypot(x - geometry.end.x, y - geometry.end.y) > 55
        )
          misses.add(id);
      }
    }
    expect(arrivals.size).toBe(4);
    expect(misses.size).toBe(6);
    expect([...arrivals].filter((id) => misses.has(id))).toEqual([]);
  });

  it('sends a miss past the torso without a contact burst', () => {
    const { container, clock, projection } = draw(shot(DemoImpact.Miss));
    clock.set(DEMO_IMPACT_PROGRESS);
    const line = container.querySelector('[data-demo-flight] line')!;
    const [x, y] = ['x2', 'y2'].map((attr) => Number(line.getAttribute(attr)));
    const target = projection.screen(OGRE.position);
    expect(Math.hypot(x - target.x, y - target.y)).toBeGreaterThan(45);
    for (const p of [0.46, 0.52, 0.66, 0.84, 1]) {
      clock.set(p);
      expect(container.querySelector('[data-demo-impact]')).toBeNull();
    }
  });

  it.each(DEMO_TEAM_SIZES)(
    'veers every single-round miss below the target’s nameplate column (%i per side)',
    (size) => {
      const scenario = createDemoScenario(size, guidedBattleCatalog());
      const projection = createTabletopProjection(
        generateHexesInRadius(scenario.radius),
        new Map(
          scenario.terrain.map((row) => [coordToKey(row.coordinate), row]),
        ),
        0,
      );
      const misses = scenario.steps.filter(
        (step) => step.shot && !step.shot.payload.hit,
      );
      expect(misses.length).toBeGreaterThan(0);
      for (const step of misses) {
        const geometry = demoShotGeometry(step, projection, new Map())!;
        if (geometry.effect.projectileCount !== 1) continue;
        const target = step.before.find(
          (unit) => unit.token.unitId === step.shot!.payload.targetId,
        )!.token;
        const ground = projection.screen(target.position);
        const bounds = tabletopLabelModelBounds(target, 0);
        const { end } = geometry;
        const overHead =
          end.y < ground.y + bounds.top &&
          Math.abs(end.x - ground.x) < bounds.halfWidth;
        expect({ step: step.id, overHead }).toEqual({
          step: step.id,
          overHead: false,
        });
      }
    },
  );

  it('leaves a trace from the muzzle to the impact while the blast is visible', () => {
    const step = shot(DemoImpact.Engine, 'energy');
    const { container, clock, projection } = draw(step);
    const geometry = demoShotGeometry(step, projection, new Map())!;
    const trace = () => container.querySelector('[data-shot-trace] line');
    expect(trace()).toBeNull();
    clock.set(0.6);
    expect(container.querySelector('[data-shockwave]')).toBeInTheDocument();
    expect(trace()).toHaveAttribute('x1', String(geometry.origin.x));
    expect(trace()).toHaveAttribute('y1', String(geometry.origin.y));
    expect(trace()).toHaveAttribute('x2', String(geometry.end.x));
    expect(trace()).toHaveAttribute('y2', String(geometry.end.y));
    expect(trace()).not.toHaveAttribute('stroke-dasharray');
    clock.set(0.22);
    expect(trace()).toBeNull();
  });

  it('distinguishes each reduced-motion result by shape at the real endpoint', () => {
    const shapes = new Set<string>();
    for (const impact of Object.values(DemoImpact)) {
      const step = shot(impact);
      const { container, clock, projection } = draw(step, true);
      const { end } = demoShotGeometry(step, projection, new Map())!;
      const marker = () => container.querySelector('[data-static-result]');
      expect(marker()).toBeNull();
      clock.set(DEMO_IMPACT_PROGRESS);
      expect(marker()).toHaveAttribute('data-static-result', impact);
      expect(marker()).toHaveAttribute(
        'transform',
        `translate(${end.x} ${end.y})`,
      );
      const shape = marker()!.querySelector('path')!.getAttribute('d');
      expect(shape).toBeTruthy();
      shapes.add(shape!);
      clock.set(0.1);
      expect(marker()).toBeNull();
    }
    expect(shapes.size).toBe(4);
  });

  it('uses two static poses for reduced motion and ignores non-shooting steps', () => {
    const { container, clock } = draw(shot(DemoImpact.Engine), true);
    const start = container.innerHTML;
    clock.set(0.44);
    expect(container.innerHTML).toEqual(start);
    clock.set(0.46);
    const result = container.innerHTML;
    expect(result).not.toBe(start);
    clock.set(1);
    expect(container.innerHTML).toEqual(result);
    expect(
      container.querySelector(
        '[data-spark], [data-shockwave], [data-projectile]',
      ),
    ).toBeNull();
    expect(
      draw(KILL_STEP).container.querySelector('[data-demo-effects]'),
    ).toBeNull();
  });
});

function contact(attack: 'punch' | 'charge' | 'dfa'): IDemoStep {
  return {
    ...KILL_STEP,
    phase: GamePhase.PhysicalAttack,
    after: KILL_STEP.before,
    melee: {
      window: 'early',
      attack,
      targetId: OGRE.unitId,
      damage: 10,
      selfDamage: attack === 'punch' ? 0 : 4,
    },
  };
}

describe('the scripted melee contact layer', () => {
  const badges = (root: Element) =>
    Array.from(root.querySelectorAll('[data-demo-loss]'), (badge) => [
      badge.getAttribute('data-unit-id'),
      badge.textContent,
    ]);
  const incoming = (root: Element) =>
    Array.from(root.querySelectorAll('[data-demo-incoming]'), (cue) =>
      cue.getAttribute('data-unit-id'),
    );

  const FIGURES: ReadonlyArray<
    readonly [string, Readonly<Record<string, readonly IMechPart[]>>]
  > = [
    ['tactical markers', {}],
    ['fitted prints', { alpha: MERGED, [OGRE.unitId]: SEGMENTED }],
    [
      'assault prints',
      { alpha: ASSAULT_MERGED, [OGRE.unitId]: ASSAULT_SEGMENTED },
    ],
  ];

  it.each(
    (['charge', 'dfa'] as const).flatMap((attack) =>
      FIGURES.map(([label, byUnit]) => [attack, label, byUnit] as const),
    ),
  )(
    'shows %s losses on both units (%s) at contact and undoes them on rewind',
    (attack, _label, byUnit) => {
      const { container, clock, projection } = draw(
        contact(attack),
        false,
        0,
        prints(byUnit),
      );
      expect(badges(container)).toEqual([]);
      expect(incoming(container)).toEqual([]);
      clock.set(DEMO_IMPACT_PROGRESS);
      expect(badges(container)).toEqual([
        [OGRE.unitId, '−10'],
        ['alpha', '−4'],
      ]);
      expect(incoming(container)).toEqual([OGRE.unitId, 'alpha']);
      const impacts = Array.from(
        container.querySelectorAll('[data-demo-impact]'),
      );
      expect(impacts).toHaveLength(2);
      // Each badge sits beside its own unit at torso height, on the side
      // away from the blow: below the head line where every head-slot
      // nameplate sits, and clear of both silhouettes.
      const units = [OGRE, KILL_STEP.before[0].token] as const;
      for (const [index, token] of units.entries()) {
        const other = units[1 - index];
        const badge = container.querySelector(
          `[data-demo-loss][data-unit-id="${token.unitId}"]`,
        )!;
        const [x, y] = badge
          .getAttribute('transform')!
          .match(/-?[\d.]+/g)!
          .map(Number);
        const plate = badge.querySelector('rect')!;
        const halfWidth = Number(plate.getAttribute('width')) / 2;
        const halfHeight = Number(plate.getAttribute('height')) / 2;
        const ground = projection.screen(token.position);
        const away = Math.sign(ground.x - projection.screen(other.position).x);
        const bounds = tabletopLabelModelBounds(
          token,
          projection.rotationStep,
          byUnit[token.unitId],
        );
        expect(y - halfHeight).toBeGreaterThanOrEqual(ground.y + bounds.top);
        expect(y).toBeLessThan(ground.y);
        expect((x - ground.x) * away - halfWidth).toBeGreaterThanOrEqual(
          bounds.halfWidth,
        );
      }
      const frame = container.innerHTML;
      clock.set(0.3);
      expect(badges(container)).toEqual([]);
      clock.set(DEMO_IMPACT_PROGRESS);
      expect(container.innerHTML).toEqual(frame);
    },
  );

  type Rect = { x: number; y: number; width: number; height: number };
  function drawFramed(
    step: IDemoStep,
    scale: number,
    viewport: Rect | null,
    drawn: readonly Rect[] | null = null,
    badgeLayer = true,
  ) {
    const clock = testClock(DEMO_IMPACT_PROGRESS);
    const projection = createTabletopProjection(
      generateHexesInRadius(SCENARIO.radius),
      new Map(SCENARIO.terrain.map((row) => [coordToKey(row.coordinate), row])),
      0,
    );
    const { container } = render(
      <svg>
        <TabletopProjectionContext.Provider value={projection}>
          <TabletopScaleContext.Provider value={scale}>
            <TabletopVisibleRectContext.Provider value={viewport}>
              <DemoEffects step={step} clock={clock} reducedMotion={false} />
              <TabletopFootprintsContext.Provider
                value={drawn && { viewport: null, occupied: drawn }}
              >
                {badgeLayer && <DemoLossBadges step={step} clock={clock} />}
              </TabletopFootprintsContext.Provider>
            </TabletopVisibleRectContext.Provider>
          </TabletopScaleContext.Provider>
        </TabletopProjectionContext.Provider>
      </svg>,
    );
    return { container, projection };
  }

  it('sizes the loss badge for the screen at phone zoom', () => {
    const scale = 0.55;
    const { container } = drawFramed(contact('dfa'), scale, null);
    for (const badge of container.querySelectorAll('[data-demo-loss]')) {
      const font = Number(
        badge.querySelector('text')!.getAttribute('font-size'),
      );
      expect(font * scale).toBeGreaterThanOrEqual(13);
      const width = Number(badge.querySelector('rect')!.getAttribute('width'));
      expect(width).toBeGreaterThan(badge.textContent!.length * font * 0.6);
    }
    expect(badges(container)).toEqual([
      [OGRE.unitId, '−10'],
      ['alpha', '−4'],
    ]);
  });

  it('leaves out a loss badge with no room on the visible map but keeps the chevron', () => {
    const { container, projection } = drawFramed(contact('punch'), 0.55, null);
    expect(badges(container)).toHaveLength(1);
    const ground = projection.screen(OGRE.position);
    const { container: offscreen } = drawFramed(contact('punch'), 0.55, {
      x: ground.x + 2000,
      y: ground.y,
      width: 300,
      height: 300,
    });
    expect(badges(offscreen)).toEqual([]);
    expect(incoming(offscreen)).toEqual([OGRE.unitId]);
  });

  it('draws the loss badges only in their own layer, leaving contact art in the effects', () => {
    const { container } = drawFramed(contact('dfa'), 0.55, null, null, false);
    expect(badges(container)).toEqual([]);
    expect(incoming(container)).toEqual([OGRE.unitId, 'alpha']);
    expect(container.querySelectorAll('[data-demo-impact]')).toHaveLength(2);
  });

  it('moves a loss badge off a name plate the map published, in its CSS pixels', () => {
    const scale = 0.55;
    const plateOver = (badge: Element) => {
      const [x, y] = badge
        .getAttribute('transform')!
        .match(/-?[\d.]+/g)!
        .map(Number);
      const plate = badge.querySelector('rect')!;
      const width = Number(plate.getAttribute('width'));
      const height = Number(plate.getAttribute('height'));
      return {
        x: (x - width / 2) * scale,
        y: (y - height / 2) * scale,
        width: width * scale,
        height: height * scale,
      };
    };
    const { container: bare } = drawFramed(contact('dfa'), scale, null);
    const own = bare.querySelector('[data-demo-loss][data-unit-id="alpha"]')!;
    const name = plateOver(own);
    const { container } = drawFramed(contact('dfa'), scale, null, [name]);
    expect(badges(container)).toEqual([
      [OGRE.unitId, '−10'],
      ['alpha', '−4'],
    ]);
    const moved = container.querySelector(
      '[data-demo-loss][data-unit-id="alpha"]',
    )!;
    const placed = plateOver(moved);
    expect(
      placed.x < name.x + name.width &&
        name.x < placed.x + placed.width &&
        placed.y < name.y + name.height &&
        name.y < placed.y + placed.height,
    ).toBe(false);
  });

  it('marks only the target for an attack without self-damage', () => {
    const { container, clock } = draw(contact('punch'));
    clock.set(0.6);
    expect(badges(container)).toEqual([[OGRE.unitId, '−10']]);
    expect(incoming(container)).toEqual([OGRE.unitId]);
  });

  it('keeps both loss badges as two static poses under reduced motion', () => {
    const { container, clock } = draw(contact('charge'), true);
    const start = container.innerHTML;
    clock.set(0.44);
    expect(container.innerHTML).toEqual(start);
    expect(badges(container)).toEqual([]);
    clock.set(DEMO_IMPACT_PROGRESS);
    const result = container.innerHTML;
    expect(badges(container)).toHaveLength(2);
    expect(incoming(container)).toHaveLength(2);
    expect(container.querySelector('[data-demo-impact]')).toBeNull();
    clock.set(1);
    expect(container.innerHTML).toEqual(result);
  });
});
