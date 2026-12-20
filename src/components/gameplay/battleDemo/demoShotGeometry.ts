/** Put reversible effects into the same upright world space as the miniatures.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { WeaponEffectDescriptor } from '@/utils/effects/weaponEffectMap';

import {
  resolveGeometry,
  projectileBreakdown,
} from '@/components/gameplay/effects/AttackEffectsLayer.geometry';
import { type ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { resolveWeaponEffect } from '@/utils/effects/weaponEffectMap';

import {
  DemoFigurePick,
  demoFigurePoint,
  type DemoMiniatures,
  type IPoint,
} from './demoFigureAnchors';
import { demoFrames, type IDemoStep } from './types';

export type { IPoint } from './demoFigureAnchors';

export interface IDemoShotGeometry {
  readonly origin: IPoint;
  readonly end: IPoint;
  readonly effect: WeaponEffectDescriptor;
  readonly destinations: readonly IPoint[];
}

const NO_MINIATURES: DemoMiniatures = new Map();

/** Fitted models come from `useBattleMiniatures()`; any unit missing from
 * `miniatures` is drawn, and therefore hit, as the tactical marker. */
export function demoShotGeometry(
  step: IDemoStep,
  projection: ITabletopProjection | null,
  spacing: ReadonlyMap<string, number>,
  shot = step.shot,
  miniatures: DemoMiniatures = NO_MINIATURES,
): IDemoShotGeometry | null {
  if (!shot) return null;
  const { payload, weaponName } = shot;
  const tokens = new Map(
    demoFrames(step).before.map(({ token }) => [token.unitId, token]),
  );
  const actor = tokens.get(payload.attackerId);
  const target = tokens.get(payload.targetId);
  const geometry = resolveGeometry(payload, tokens, projection?.screen);
  if (!geometry || !actor || !target) return null;
  const effect = resolveWeaponEffect({ ...payload, weaponName });
  const origin = projection
    ? demoFigurePoint(
        actor,
        projection,
        spacing,
        miniatures,
        DemoFigurePick.Muzzle,
      )
    : geometry.start;
  const end = projection
    ? demoFigurePoint(
        target,
        projection,
        spacing,
        miniatures,
        DemoFigurePick.Contact,
        payload.location,
      )
    : geometry.target;
  const { hitCount } = projectileBreakdown(payload, effect.projectileCount);
  // Aim to one side as well as beyond. A collinear overshoot would cross
  // the target's body, reading as a hit even without a contact flash.
  // The first miss takes the side that falls down the screen, so a lone
  // miss never climbs through the nameplate above the target's head.
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const downward = dx < 0 ? -1 : 1;
  const distance = Math.hypot(dx, dy) || 1;
  const extra = Math.hypot(
    geometry.overshoot.x - geometry.target.x,
    geometry.overshoot.y - geometry.target.y,
  );
  const destinations = Array.from(
    { length: effect.projectileCount },
    (_, index) => {
      if (index < hitCount) return end;
      const miss = index - hitCount;
      const direction = miss % 2 === 0 ? downward : -downward;
      const sideways =
        direction * (48 + Math.floor(miss / 2) * 14) * (1 + extra / distance);
      return {
        x: end.x + (dx * extra - dy * sideways) / distance,
        y: end.y + (dy * extra + dx * sideways) / distance,
      };
    },
  );
  return {
    origin,
    effect,
    end: payload.hit ? end : (destinations[0] ?? end),
    destinations,
  };
}
