import {
  declarePhysicalIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { asPhysicalPayload } from '@/lib/p2p/intentTranslationPayloads';
import { MODIFIER_ONLY_PHYSICAL_WEAPON_IDS } from '@/simulation/runner/__tests__/physicalWeaponCatalogBoundary.test-helpers';
import { type IGameIntent } from '@/types/gameplay';
import { PhysicalIntentSchema } from '@/types/multiplayer/Protocol';
import { SUPPORTED_PHYSICAL_ATTACK_TYPES } from '@/utils/gameplay/physicalAttacks';

describe('physical weapon catalog runtime boundary', () => {
  it('accepts every runtime physical attack type through the intent and wire validators', () => {
    for (const attackType of SUPPORTED_PHYSICAL_ATTACK_TYPES) {
      const intent = declarePhysicalIntent('peer-1', {
        attackerId: 'attacker',
        targetId: 'target',
        attackType,
      });
      const wire = toServerIntent(intent);

      expect(wire).toEqual({
        kind: 'Physical',
        attackerId: 'attacker',
        targetId: 'target',
        attackType,
      });
      expect(
        asPhysicalPayload({
          attackerId: 'attacker',
          targetId: 'target',
          attackType,
        }),
      ).toMatchObject({ attackType });
      expect(PhysicalIntentSchema.safeParse(wire).success).toBe(true);
    }
  });

  it('rejects modifier-only physical equipment before runtime action dispatch', () => {
    for (const weaponId of MODIFIER_ONLY_PHYSICAL_WEAPON_IDS) {
      const intent: IGameIntent = {
        type: 'declarePhysical',
        authorPeerId: 'peer-1',
        payload: {
          attackerId: 'attacker',
          targetId: 'target',
          attackType: weaponId,
        },
      };
      const wirePayload = {
        kind: 'Physical',
        attackerId: 'attacker',
        targetId: 'target',
        attackType: weaponId,
      };

      expect(toServerIntent(intent)).toBeNull();
      expect(asPhysicalPayload(intent.payload)).toBeNull();
      expect(PhysicalIntentSchema.safeParse(wirePayload).success).toBe(false);
    }
  });
});
