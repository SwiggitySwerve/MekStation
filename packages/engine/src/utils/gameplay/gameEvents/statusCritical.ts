import {
  GameEventType,
  type GamePhase,
  type IAmmoExplosionPayload,
  type ICriticalHitPayload,
  type ICriticalHitResolvedPayload,
  type IGameEvent,
} from '@/types/gameplay';

import type {
  GameplayEventContextArgs,
  IGameplayEventContext,
} from './eventContext';

import { createEventBase } from './base';
import { createStatusCheckEvent } from './statusChecksCommon';

type IAmmoExplosionEventOptions = Omit<
  IAmmoExplosionPayload,
  'unitId' | 'location' | 'damage' | 'source'
>;

export function createAmmoExplosionEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  location: string,
  damage: number,
  source: IAmmoExplosionPayload['source'],
  options?: IAmmoExplosionEventOptions,
): IGameEvent {
  const payload: IAmmoExplosionPayload = {
    unitId,
    location,
    damage,
    source,
    ...(options?.binId !== undefined ? { binId: options.binId } : {}),
    ...(options?.equipmentName !== undefined
      ? { equipmentName: options.equipmentName }
      : {}),
    ...(options?.weaponType !== undefined
      ? { weaponType: options.weaponType }
      : {}),
    ...(options?.roundsDestroyed !== undefined
      ? { roundsDestroyed: options.roundsDestroyed }
      : {}),
    ...(options?.caseProtection !== undefined
      ? { caseProtection: options.caseProtection }
      : {}),
    ...(options?.reducedTo !== undefined
      ? { reducedTo: options.reducedTo }
      : {}),
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.AmmoExplosion,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

export interface ICreateCriticalHitEventInput
  extends IGameplayEventContext, ICriticalHitPayload {}

type CriticalHitEventArgs = [
  ...GameplayEventContextArgs,
  location: string,
  sourceUnitId?: string,
  component?: string,
  count?: number,
];

function normalizeCriticalHitEventInput(
  args: [ICreateCriticalHitEventInput] | CriticalHitEventArgs,
): ICreateCriticalHitEventInput {
  if (args.length === 1) return args[0];

  const [
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    location,
    sourceUnitId,
    component,
    count,
  ] = args;
  return {
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    location,
    sourceUnitId,
    component,
    count,
  };
}

export function createCriticalHitEvent(
  ...args: [ICreateCriticalHitEventInput] | CriticalHitEventArgs
): IGameEvent {
  const eventInput = normalizeCriticalHitEventInput(args);
  const payload: ICriticalHitPayload = {
    unitId: eventInput.unitId,
    location: eventInput.location,
    ...(eventInput.sourceUnitId !== undefined
      ? { sourceUnitId: eventInput.sourceUnitId }
      : {}),
    ...(eventInput.component !== undefined
      ? { component: eventInput.component }
      : {}),
    ...(eventInput.count !== undefined ? { count: eventInput.count } : {}),
  };

  return {
    ...createEventBase(
      eventInput.gameId,
      eventInput.sequence,
      GameEventType.CriticalHit,
      eventInput.turn,
      eventInput.phase,
      eventInput.sourceUnitId ?? eventInput.unitId,
    ),
    payload,
  };
}

interface ICriticalHitResolvedEventFlags {
  readonly missing?: boolean;
  readonly breached?: boolean;
  readonly hotLoaded?: boolean;
  readonly linkedCriticalWeaponId?: string;
  readonly linkedCriticalWeaponName?: string;
  readonly explosionDamage?: number;
}

export interface ICreateCriticalHitResolvedEventInput extends IGameplayEventContext {
  readonly location: string;
  readonly slotIndex: number;
  readonly componentType: string;
  readonly componentName: string;
  readonly effect: string;
  readonly destroyed: boolean;
  readonly ammoBinId?: string;
  readonly edgePointsRemaining?: number;
  readonly weaponId?: string;
  readonly flags?: ICriticalHitResolvedEventFlags;
}

type CriticalHitResolvedEventArgs = [
  ...GameplayEventContextArgs,
  location: string,
  slotIndex: number,
  componentType: string,
  componentName: string,
  effect: string,
  destroyed: boolean,
  ammoBinId?: string,
  edgePointsRemaining?: number,
  weaponId?: string,
  flags?: ICriticalHitResolvedEventFlags,
];

function normalizeCriticalHitResolvedEventInput(
  args: [ICreateCriticalHitResolvedEventInput] | CriticalHitResolvedEventArgs,
): ICreateCriticalHitResolvedEventInput {
  if (args.length === 1) return args[0];

  const [
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    location,
    slotIndex,
    componentType,
    componentName,
    effect,
    destroyed,
    ammoBinId,
    edgePointsRemaining,
    weaponId,
    flags,
  ] = args;
  return {
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    location,
    slotIndex,
    componentType,
    componentName,
    effect,
    destroyed,
    ammoBinId,
    edgePointsRemaining,
    weaponId,
    flags,
  };
}

export function createCriticalHitResolvedEvent(
  ...args: [ICreateCriticalHitResolvedEventInput] | CriticalHitResolvedEventArgs
): IGameEvent {
  const eventInput = normalizeCriticalHitResolvedEventInput(args);
  const payload: ICriticalHitResolvedPayload = {
    unitId: eventInput.unitId,
    location: eventInput.location,
    slotIndex: eventInput.slotIndex,
    componentType: eventInput.componentType,
    componentName: eventInput.componentName,
    ...(eventInput.weaponId !== undefined
      ? { weaponId: eventInput.weaponId }
      : {}),
    effect: eventInput.effect,
    destroyed: eventInput.destroyed,
    ...(eventInput.ammoBinId !== undefined
      ? { ammoBinId: eventInput.ammoBinId }
      : {}),
    ...(eventInput.flags?.missing !== undefined
      ? { missing: eventInput.flags.missing }
      : {}),
    ...(eventInput.flags?.breached !== undefined
      ? { breached: eventInput.flags.breached }
      : {}),
    ...(eventInput.flags?.hotLoaded !== undefined
      ? { hotLoaded: eventInput.flags.hotLoaded }
      : {}),
    ...(eventInput.flags?.linkedCriticalWeaponId !== undefined
      ? { linkedCriticalWeaponId: eventInput.flags.linkedCriticalWeaponId }
      : {}),
    ...(eventInput.flags?.linkedCriticalWeaponName !== undefined
      ? { linkedCriticalWeaponName: eventInput.flags.linkedCriticalWeaponName }
      : {}),
    ...(eventInput.flags?.explosionDamage !== undefined
      ? { explosionDamage: eventInput.flags.explosionDamage }
      : {}),
    ...(eventInput.edgePointsRemaining !== undefined
      ? { edgePointsRemaining: eventInput.edgePointsRemaining }
      : {}),
  };

  return createStatusCheckEvent(
    GameEventType.CriticalHitResolved,
    eventInput,
    payload,
  );
}
