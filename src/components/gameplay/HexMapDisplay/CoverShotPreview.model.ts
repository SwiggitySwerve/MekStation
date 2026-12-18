/**
 * Pure model for the selected-target firing preview.
 *
 * Everything shown comes from the combat projection the map already holds:
 * the projected target number, its modifier stack and the shared LOS
 * blocker. Nothing is recomputed from terrain. When the evidence does not
 * support a value (selected weapons disagree, the number is capped, or the
 * stack does not sum to it) that value is left out instead of guessed.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import type {
  ICombatRangeHex,
  IHexCoordinate,
  IToHitModifier,
} from '@/types/gameplay';

import { readShotCover, ShotCoverKind } from '../shotCover';
import { appliedCombatCoverModifier } from './HexCell.combatBadgeSummaries';

export type CoverShotCoverKind = 'partial' | 'hull-down' | 'partial+hull-down';

export interface ICoverShotCoverBadge {
  /** Cover penalty that actually applies to this shot. */
  readonly penalty: number;
  readonly kind: CoverShotCoverKind;
  /** The known LOS blocker, else the target hex. */
  readonly anchor: IHexCoordinate;
  readonly at: 'blocker' | 'target';
  readonly reason?: string;
}

export interface ICoverShotTerrainBadge {
  /** Target-hex woods / smoke penalty; not cover. */
  readonly penalty: number;
  readonly kind: ShotCoverKind;
  readonly label: 'Woods' | 'Smoke' | 'Terrain';
  readonly anchor: IHexCoordinate;
  readonly reason?: string;
}

export interface ICoverShotModel {
  readonly kind: 'shot';
  readonly target: IHexCoordinate;
  /** Exact projected target number; absent when selected weapons differ. */
  readonly targetNumber?: number;
  /** The same shot without cover or target terrain, when provable. */
  readonly openTargetNumber?: number;
  readonly cover?: ICoverShotCoverBadge;
  readonly terrain?: ICoverShotTerrainBadge;
}

export interface ICoverShotBlockedModel {
  readonly kind: 'blocked';
  readonly anchor: IHexCoordinate;
  readonly reason: string;
}

export type CoverShotPreviewModel = ICoverShotModel | ICoverShotBlockedModel;

function hasVisibleTarget(combat: ICombatRangeHex): boolean {
  return (
    combat.hasTarget &&
    combat.visibleTargetUnitIds.length > 0 &&
    combat.targetVisibilityState !== 'hidden' &&
    combat.targetVisibilityState !== 'lastKnown'
  );
}

interface IProjectedShot {
  readonly targetNumber?: number;
  readonly modifiers?: readonly IToHitModifier[];
}

/**
 * One target number for the selected volley, or none when the available
 * weapons project different numbers.
 */
function projectedShot(combat: ICombatRangeHex): IProjectedShot {
  const options = combat.weaponRangeOptions.filter(
    (option) => option.available && option.toHitNumber !== undefined,
  );
  const numbers = new Set(options.map((option) => option.toHitNumber));
  if (numbers.size > 1) return {};
  if (numbers.size === 1) {
    const [targetNumber] = numbers;
    if (combat.toHitNumber === targetNumber) {
      return { targetNumber, modifiers: combat.toHitModifiers };
    }
    return { targetNumber, modifiers: options[0].toHitModifiers };
  }
  return {
    targetNumber: combat.toHitNumber,
    modifiers: combat.toHitModifiers,
  };
}

function coverKind(combat: ICombatRangeHex): CoverShotCoverKind {
  const partial = combat.targetCoverModifier > 0;
  const hullDown = (combat.targetHullDownModifier ?? 0) > 0;
  if (partial && hullDown) return 'partial+hull-down';
  return hullDown ? 'hull-down' : 'partial';
}

function coverBadge(combat: ICombatRangeHex): ICoverShotCoverBadge | undefined {
  const penalty = appliedCombatCoverModifier(combat);
  if (penalty <= 0) return undefined;
  const kind = coverKind(combat);
  // The first LOS annotation can be woods near the shooter. Only the
  // cover provider can identify which intervening hex shields the target.
  const blocker = kind !== 'hull-down' ? combat.targetCoverHex : undefined;
  return {
    penalty,
    kind,
    anchor: blocker ?? combat.hex,
    at: blocker ? 'blocker' : 'target',
    reason: combat.targetHullDownReason ?? combat.targetCoverReason,
  };
}

function terrainLabel(kind: ShotCoverKind): ICoverShotTerrainBadge['label'] {
  if (kind === ShotCoverKind.LightWoods || kind === ShotCoverKind.HeavyWoods)
    return 'Woods';
  return kind === ShotCoverKind.Smoke ? 'Smoke' : 'Terrain';
}

export function buildCoverShotPreviewModel(
  combat: ICombatRangeHex | undefined,
): CoverShotPreviewModel | null {
  if (!combat || !hasVisibleTarget(combat)) return null;

  if (!combat.attackable) {
    const blocker = combat.lineOfSightBlocker;
    if (combat.losState !== 'blocked' || combat.indirectFireAvailable) {
      return null;
    }
    if (!blocker) return null;
    return { kind: 'blocked', anchor: blocker.hex, reason: blocker.reason };
  }

  const shot = projectedShot(combat);
  const cover = coverBadge(combat);
  const terms = readShotCover(
    shot.targetNumber,
    shot.modifiers ?? combat.toHitModifiers,
  );
  const terrain = terms.terrain.length
    ? {
        penalty: terms.terrainPenalty,
        kind: terms.terrain[0].kind,
        label: terrainLabel(terms.terrain[0].kind),
        anchor: combat.hex,
      }
    : undefined;
  if (shot.targetNumber === undefined && !cover && !terrain) return null;

  return {
    kind: 'shot',
    target: combat.hex,
    targetNumber: shot.targetNumber,
    openTargetNumber:
      terms.penalty === (cover?.penalty ?? 0)
        ? terms.openTargetNumber
        : undefined,
    cover,
    terrain,
  };
}
