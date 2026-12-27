import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  ArmorPipState,
  BipedPipLocation,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  ILocationDestroyedPayload,
  IMechToken,
  IUnitDestroyedPayload,
  IUnitToken,
} from '@/types/gameplay';

import {
  effectAnchorForLocation,
  type EffectLocation,
} from '@/components/gameplay/effects/damageEffectHelpers';
import { DebrisCloud } from '@/components/gameplay/effects/DebrisCloud';
import { EngineFire } from '@/components/gameplay/effects/EngineFire';
import { HitLocationFlash } from '@/components/gameplay/effects/HitLocationFlash';
import { PersistentEffectsLayer } from '@/components/gameplay/effects/PersistentEffectsLayer';
import { SmokePuff } from '@/components/gameplay/effects/SmokePuff';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TokenUnitType } from '@/types/gameplay';
import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { uniformBipedLocations } from '../../sprites/__tests__/uniformBipedLocations.test-helpers';

interface DamageAppliedPayloadWithTransfer extends IDamageAppliedPayload {
  readonly fromLocation: string;
  readonly toLocation: string;
}

function svgRender(ui: React.ReactElement): ReturnType<typeof render> {
  return render(<svg>{ui}</svg>);
}

function buildEvent(
  id: string,
  type: GameEventType,
  payload: IGameEvent['payload'],
  sequence = 1,
): IGameEvent {
  return {
    id,
    gameId: 'g1',
    sequence,
    timestamp: `2026-01-01T00:00:0${sequence}.000Z`,
    type,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload,
  };
}

function damagePayload(
  overrides: Partial<IDamageAppliedPayload> = {},
): IDamageAppliedPayload {
  return {
    unitId: 'u1',
    location: 'right_arm',
    damage: 7,
    armorRemaining: 3,
    structureRemaining: 8,
    locationDestroyed: false,
    ...overrides,
  };
}

function locationDestroyedPayload(
  overrides: Partial<ILocationDestroyedPayload> = {},
): ILocationDestroyedPayload {
  return {
    unitId: 'u1',
    location: 'left_arm',
    ...overrides,
  };
}

function engineCritPayload(
  overrides: Partial<ICriticalHitResolvedPayload> = {},
): ICriticalHitResolvedPayload {
  return {
    unitId: 'u1',
    location: 'center_torso',
    slotIndex: 3,
    componentType: 'engine',
    componentName: 'Fusion Engine',
    effect: 'engine_hit',
    destroyed: false,
    ...overrides,
  };
}

function unitDestroyedPayload(): IUnitDestroyedPayload {
  return {
    unitId: 'u1',
    cause: 'damage',
  };
}

function token(overrides: Partial<IMechToken> = {}): IMechToken {
  return {
    unitId: 'u1',
    name: 'Atlas',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'ATL',
    unitType: TokenUnitType.Mech,
    ...overrides,
  };
}

function armorStateWithDestroyed(location: BipedPipLocation): ArmorPipState {
  return {
    archetype: 'humanoid',
    locations: {
      ...uniformBipedLocations('full'),
      [location]: 'destroyed',
    },
  };
}

function expectedSmokeTransform(
  position: IUnitToken['position'],
  location: EffectLocation,
): string {
  const pixel = hexToPixel(position);
  const anchor = effectAnchorForLocation(location);
  return `translate(${pixel.x + anchor.x}, ${pixel.y + anchor.y}) scale(1)`;
}

export {
  DebrisCloud,
  EngineFire,
  GameEventType,
  GameSide,
  HexMapDisplay,
  HitLocationFlash,
  PersistentEffectsLayer,
  SmokePuff,
  act,
  armorStateWithDestroyed,
  buildEvent,
  damagePayload,
  engineCritPayload,
  expectedSmokeTransform,
  locationDestroyedPayload,
  render,
  screen,
  svgRender,
  token,
  unitDestroyedPayload,
};

export type { DamageAppliedPayloadWithTransfer, IGameEvent };
