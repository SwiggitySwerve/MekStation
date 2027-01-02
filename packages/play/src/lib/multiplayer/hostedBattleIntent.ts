import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameIntent } from '@/types/gameplay';

import {
  activateMovementEnhancementIntent,
  changeAltitudeIntent,
  clearTurretJamIntent,
  clearWeaponJamIntent,
  chooseArrivalHexIntent,
  chooseC3NetworkIntent,
  concedeIntent,
  declareAttackIntent,
  declareResultIntent,
  declareHexAttackIntent,
  declareMovementIntent,
  declarePhysicalIntent,
  ejectIntent,
  enterTunnelIntent,
  endPhaseIntent,
  flyIntent,
  passActivationIntent,
  requestSpotIntent,
  bombIntent,
  strafeIntent,
  switchStealthArmorIntent,
  switchEquipmentIntent,
  unitOrderIntent,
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
      return concedeIntent(peer, { side: order.side as GameSide });
    case 'DeclareResult': {
      const { kind: _, ...payload } = order;
      return declareResultIntent(peer, payload);
    }
    case 'RequestSpot': {
      const { unitId, targetId } = order;
      return requestSpotIntent(peer, { unitId, targetId });
    }
    case 'ClearTurretJam':
      return clearTurretJamIntent(peer, { unitId: order.unitId });
    case 'ClearWeaponJam':
      return clearWeaponJamIntent(peer, {
        unitId: order.unitId,
        weaponId: order.weaponId,
      });
    case 'SwitchStealthArmor': {
      const { unitId, on } = order;
      return switchStealthArmorIntent(peer, { unitId, on });
    }
    case 'SwitchEquipment': {
      const { unitId, on, weaponId } = order;
      return switchEquipmentIntent(peer, { unitId, on, weaponId });
    }
    case 'ChooseC3Network': {
      const { unitId, peerId } = order;
      return chooseC3NetworkIntent(peer, { unitId, peerId });
    }
    case 'ChooseArrivalHex': {
      const { unitId, hex } = order;
      return chooseArrivalHexIntent(peer, { unitId, hex });
    }
    case 'EnterTunnel': {
      const { unitId, exit } = order;
      return enterTunnelIntent(peer, { unitId, exit });
    }
    case 'Fly': {
      const { unitId, orders } = order;
      return flyIntent(peer, { unitId, orders });
    }
    case 'Eject':
      return ejectIntent(peer, { unitId: order.unitId });
    case 'Withdraw': {
      const { unitId, edge } = order;
      return {
        type: 'withdraw',
        payload: { unitId, edge },
        authorPeerId: peer,
      };
    }
    case 'UnitOrder': {
      const { unitId, order: given, troopers, charge } = order;
      return unitOrderIntent(peer, {
        unitId,
        order: given,
        troopers,
        charge,
      });
    }
    case 'ChangeAltitude': {
      const { unitId, direction } = order;
      return changeAltitudeIntent(peer, { unitId, direction });
    }
    case 'ActivateMovementEnhancement': {
      const { unitId, enhancement } = order;
      return activateMovementEnhancementIntent(peer, { unitId, enhancement });
    }
    case 'Move': {
      const { kind: _, ...payload } = order;
      return declareMovementIntent(peer, payload);
    }
    case 'Physical': {
      const { kind: _, ...payload } = order;
      return declarePhysicalIntent(peer, payload);
    }
    case 'HexAttack': {
      const { kind: _, ...payload } = order;
      return declareHexAttackIntent(peer, payload);
    }
    case 'Strafe': {
      const { kind: _, ...payload } = order;
      return strafeIntent(peer, payload);
    }
    case 'Bomb': {
      const { kind: _, ...payload } = order;
      return bombIntent(peer, payload);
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
