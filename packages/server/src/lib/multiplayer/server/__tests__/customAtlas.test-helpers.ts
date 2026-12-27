/** A saved custom Atlas for server tests. Not a test file. */

import { getUnitRepository } from '@/services/units/UnitRepository';
import {
  GameEventType,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

/** The Atlas AS7-D with this LEFT_ARM armor, as a library save receives it. */
export function libraryPayload(
  leftArm: number,
  variant?: string,
): Record<string, unknown> {
  return {
    ...atlas,
    id: 'forged-inner-id',
    ...(variant && { variant }),
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

/** Persists one saved design and returns the `custom-` reference it got. */
export function persistCustomUnit(variant: string, leftArm: number): string {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant,
    data: libraryPayload(leftArm, variant),
    notes: 'custom combat recovery fixture',
  });
  if (!created.success || !created.data) {
    throw new Error(
      `custom unit create failed: ${created.error?.message ?? 'unknown'}`,
    );
  }
  return created.data.id;
}

export function createdPayload(
  events: readonly IGameEvent[],
): IGameCreatedPayload {
  const created = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (!created) {
    throw new Error('expected GameCreated in the persisted log');
  }
  return created.payload as IGameCreatedPayload;
}
