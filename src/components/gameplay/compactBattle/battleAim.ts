/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import type {
  IAttackIntentState,
  ICombatRangeHex,
  ICombatWeaponRangeOption,
  IHexCoordinate,
  IUnitToken,
} from '@/types/gameplay';

import type { IAttackComposerContext } from '../AttackIntentComposer';

import {
  composerReadings,
  previewWeaponAtTarget,
  type IComposerReadings,
} from '../AttackIntentComposer/AttackIntentComposer.forecast';
import {
  rankTargets,
  readyMount,
} from '../AttackIntentComposer/compactShotFlow';
import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
  withholdUnmarkedFogTokens,
} from '../fogVisibility';

export interface IBattleAim extends IComposerReadings {
  readonly origin: IHexCoordinate;
}

export interface IBattleShooter {
  readonly id: string;
  readonly context: IAttackComposerContext;
  readonly origin: IHexCoordinate;
  readonly targets: readonly IUnitToken[];
}
export interface IWeaponTarget {
  readonly combat: ICombatRangeHex;
  readonly option: ICombatWeaponRangeOption & { readonly toHitNumber: number };
}

/** Numbers belong to visible contacts, independent of gun range and odds.
 * Keep the survivors' numbers even when the viewer feed changes order. */
export function numberVisibleTargets(
  targets: readonly IUnitToken[],
  previous?: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  const used = new Set<number>();
  for (const { unitId } of targets) {
    const number = previous?.get(unitId);
    if (number !== undefined) {
      numbers.set(unitId, number);
      used.add(number);
    }
  }
  let next = 1;
  for (const { unitId } of targets) {
    if (numbers.has(unitId)) continue;
    while (used.has(next)) next++;
    numbers.set(unitId, next++);
  }
  return numbers;
}

/** Resolve both ends from the same viewer feed used by the board. */
export function battleShooter(
  actor: string | null,
  context?: IAttackComposerContext,
): IBattleShooter | undefined {
  if (
    !actor ||
    !context?.active ||
    context.attackerId !== actor ||
    context.unit?.id !== actor ||
    !context.viewerTokens
  )
    return undefined;
  const tokens = withholdUnmarkedFogTokens(
    context.viewerTokens,
    context.session?.config?.fogOfWar === true,
  );
  const shooter = tokens.find((t) => t.unitId === actor);
  if (!shooter || !isTokenVisibleToViewer(shooter) || shooter.isDestroyed)
    return undefined;
  const origin = viewerKnownTokenPosition(shooter);
  if (!origin) return undefined;
  return {
    id: actor,
    origin,
    context:
      tokens === context.viewerTokens
        ? context
        : { ...context, viewerTokens: tokens },
    targets: tokens.filter(
      (t) =>
        t.side !== shooter.side &&
        isTokenVisibleToViewer(t) &&
        !t.isDestroyed &&
        !!viewerKnownTokenPosition(t),
    ),
  };
}

/** Only return a reading when the mount, hex and visible enemy all agree. */
export function battleGunTargets(
  shooter: IBattleShooter,
  intent: IAttackIntentState,
  weaponId: string,
): ReadonlyMap<string, IWeaponTarget> {
  const choices = new Map<string, IWeaponTarget>();
  if (!shooter.context.weapons.some((w) => w.id === weaponId)) return choices;
  for (const { unitId } of shooter.targets) {
    const combat = previewWeaponAtTarget(
      shooter.context,
      intent,
      weaponId,
      unitId,
    );
    const option = combat?.weaponRangeOptions.find(
      (w) => w.weaponId === weaponId,
    );
    if (
      !combat?.validTargetUnitIds.includes(unitId) ||
      !option?.available ||
      option.toHitNumber === undefined ||
      !Number.isFinite(option.toHitNumber)
    )
      continue;
    choices.set(unitId, {
      combat,
      option: { ...option, toHitNumber: option.toHitNumber },
    });
  }
  return choices;
}

/** Browsing a mount never changes the assignment list or focuses an enemy. */
export function battleWeaponPreview(
  shooter: IBattleShooter,
  intent: IAttackIntentState,
  pickedId?: string,
): {
  readonly weaponId?: string;
  readonly choices: ReadonlyMap<string, IWeaponTarget>;
} {
  const guns = shooter.context.weapons;
  const selected =
    guns.find((w) => w.id === pickedId)?.id ??
    intent.assignments.at(-1)?.weaponId;
  const preview = (weaponId: string) => ({
    weaponId,
    choices: battleGunTargets(shooter, intent, weaponId),
  });
  if (selected) return preview(selected);

  // Keep mount order. Skip an empty opening list when another ready weapon
  // has a shot, but leave the first ready mount visible if none can shoot.
  let first: ReturnType<typeof preview> | undefined;
  for (const gun of guns) {
    if (!readyMount(gun)) continue;
    const candidate = preview(gun.id);
    first ??= candidate;
    if (!shooter.targets.length || rankTargets(candidate).length)
      return candidate;
  }
  return first ?? { choices: new Map() };
}

/** Only the local actor may aim. Never fall back to hovered hexes or ghost contacts. */
export function battleAim(
  actor: string | null,
  intent: IAttackIntentState,
  context?: IAttackComposerContext,
  shooter = battleShooter(actor, context),
): IBattleAim | undefined {
  if (
    !shooter ||
    shooter.id !== actor ||
    !shooter.targets.some((t) => t.unitId === intent.focusedTargetId)
  )
    return undefined;
  return {
    ...composerReadings(intent, shooter.context),
    origin: shooter.origin,
  };
}
