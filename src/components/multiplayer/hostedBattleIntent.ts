/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameIntent } from '@/types/gameplay';

import {
  concedeIntent,
  declareAttackIntent,
  declareMovementIntent,
  declarePhysicalIntent,
  endPhaseIntent,
  passActivationIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { GameSide } from '@/types/gameplay';

export function hostedBattleIntent(
  peer: string,
  order: CampaignAction,
): IGameIntent {
  switch (order.kind) {
    case 'AdvancePhase':
      return endPhaseIntent(peer, order.firstMover);
    case 'Pass':
      return passActivationIntent(peer, order.unitId);
    case 'Concede':
      return concedeIntent(peer, {
        side: order.side === 'player' ? GameSide.Player : GameSide.Opponent,
      });
    case 'Move': {
      const { kind: _, ...payload } = order;
      return declareMovementIntent(peer, payload);
    }
    case 'Physical': {
      const { kind: _, ...payload } = order;
      return declarePhysicalIntent(peer, payload);
    }
    case 'Attack': {
      const { kind: _, secondaryTargets, ...payload } = order;
      return declareAttackIntent(peer, {
        ...payload,
        ...(secondaryTargets && {
          secondaryTargets: secondaryTargets.map((group) => ({
            ...group,
            modesByWeaponId: group.modesByWeaponId ?? {},
          })),
        }),
      });
    }
  }
}
