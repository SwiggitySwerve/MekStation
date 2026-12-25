import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IDesignatorMarkerAppliedPayload,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { nemesisInterceptors } from '@/utils/gameplay/designatorMarkers';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import { createGameEvent } from './utils';

export {
  iNarcHomingTeams,
  hasINarcPodType,
} from '@/utils/gameplay/missileGuidance';

/** The units with a Nemesis pod that a confusable shot goes for first. */
export function findINarcNemesisInterceptors(options: {
  currentState: IGameState;
  attackerId: string;
  targetId: string;
  weapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  ammoWeaponType: string;
}): readonly string[] {
  const { weapon } = options;
  return nemesisInterceptors(
    options.currentState.units,
    options.attackerId,
    options.targetId,
    {
      weapon,
      ammunition: options.ammoWeaponType,
      ammoState: usableAmmo(options.currentState.units[options.attackerId]),
      indirect: /\bindirect\b/i.test(options.selectedMode?.id ?? ''),
      artemisLinked:
        weapon.hasArtemisIV === true ||
        weapon.hasPrototypeArtemisIV === true ||
        weapon.hasArtemisV === true,
    },
  );
}

export function emitDesignatorMarkerApplied(options: {
  events: IGameEvent[];
  gameId: string;
  payload: IDesignatorMarkerAppliedPayload;
}): void {
  const { events, gameId, payload } = options;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.DesignatorMarkerApplied,
      payload.turn,
      GamePhase.WeaponAttack,
      payload,
      payload.attackerId,
    ),
  );
}
