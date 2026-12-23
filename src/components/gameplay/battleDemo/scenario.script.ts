/**
 * Shared authoring contract for the guided battle. Scripts supply unit actions
 * and known rolls. The ledger validates them and records each resulting frame.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  GameSide,
  type IHexCoordinate,
  type MovementAnimationMode,
} from '@/types/gameplay';

import type { DemoLocation, DemoWeapon, IDemoProfile } from './scenario.cast';
import type {
  DemoImpact,
  DemoDice as Dice,
  IDemoStep,
  IDemoMelee,
} from './types';

export type Fielded = (profile: IDemoProfile) => boolean;

export interface IShotScript {
  readonly toHit: number;
  readonly dice: Dice;
  /** Cluster roll for missile racks that hit. */
  readonly cluster?: Dice;
  /** Location roll for hits. */
  readonly location?: Dice;
  /** Authored expectation, checked against the hit-location table. */
  readonly at?: DemoLocation;
  readonly expect: DemoImpact;
}

/** Authoring surface for one scripted battle; each call appends one frame. */
export interface IDemoLedger {
  readonly initiative: (
    turn: number,
    allied: Dice,
    opposing: Dice,
    firstMover: GameSide,
    note: string,
  ) => void;
  readonly move: (
    unit: IDemoProfile,
    mode: MovementAnimationMode,
    path: readonly IHexCoordinate[],
    face: IDemoProfile,
    note: string,
  ) => void;
  readonly lockMovement: () => void;
  readonly melee: (
    window: IDemoMelee['window'],
    title: string,
    note: string,
    actor?: IDemoProfile,
    foe?: IDemoProfile,
    attack?: IDemoMelee['attack'],
  ) => void;
  readonly lockShooting: () => void;
  readonly shot: (
    attacker: IDemoProfile,
    target: IDemoProfile,
    weapon: DemoWeapon,
    script: IShotScript,
    note: string,
  ) => void;
  readonly heat: (note: string) => void;
  readonly end: (title: string, note: string) => readonly IDemoStep[];
}

export function fail(message: string): never {
  throw new Error(`Switchback Pass script: ${message}`);
}

export function sum(dice: Dice): number {
  return dice[0] + dice[1];
}

export function hexCount(count: number): string {
  return count + (count === 1 ? ' hex' : ' hexes');
}

export function demoSideName(side: GameSide): string {
  return side === GameSide.Player ? 'Allies' : 'Opponents';
}

interface IInitiativeLabels {
  readonly side: string;
  readonly score: string;
  readonly choice: 'Lead' | 'Defer';
  readonly title: string;
}

/** The spoken title and the short log cells describe the same decision.
 * Always give the allied roll first, whichever side won. */
export function initiativeLabels(
  roll: NonNullable<IDemoStep['initiative']>,
): IInitiativeLabels {
  const leads = roll.firstMover === roll.winner;
  const side = demoSideName(roll.winner);
  const score = `${sum(roll.allied)}–${sum(roll.opposing)}`;
  return {
    side,
    score,
    choice: leads ? 'Lead' : 'Defer',
    title: `${side} ${leads ? 'go first' : 'defer'} · ${score}`,
  };
}

/** Axial (q, r) pairs, starting hex first. */
export function hexPath(
  ...pairs: readonly (readonly [number, number])[]
): IHexCoordinate[] {
  return pairs.map(([q, r]) => ({ q, r }));
}
