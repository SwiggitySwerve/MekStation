import {
  GameSide,
  RangeBracket,
  GameEventType,
  type IAttackDeclaredPayload,
} from '@/types/gameplay';

import { createGameSession, startGame, declareAttack } from '../gameSession';
import {
  createConfig,
  makeCreateUnits,
  advanceToWeaponAttack,
  ac20,
} from './weaponDataWiring.test-helpers';

const createUnits = makeCreateUnits();

describe('Weapon Data Wiring', () => {
  describe('Task 1.10: weaponAttacks data stored in attack event', () => {
    it('attack declared event carries weapon data', () => {
      const units = createUnits();
      let session = createGameSession(createConfig(), units);
      session = startGame(session, GameSide.Player);
      session = advanceToWeaponAttack(session);

      session = declareAttack(
        session,
        'player-1',
        'opponent-1',
        [ac20()],
        3,
        RangeBracket.Short,
      );

      const declaredEvent = session.events.find(
        (e) => e.type === GameEventType.AttackDeclared,
      );
      const weaponAttacks = (
        declaredEvent?.payload as IAttackDeclaredPayload | undefined
      )?.weaponAttacks;
      expect(weaponAttacks).toHaveLength(1);
      expect(weaponAttacks![0]).toMatchObject({
        damage: 20,
        heat: 7,
        weaponName: 'AC/20',
      });
    });
  });
});
