/** The computer's gear orders and two-handed blows in a campaign battle. */
import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';

import type { ICampaignBattle } from '../campaignBattle';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
import { opponentId } from './campaignBattleFixture';
import { battleOf, holdUntil } from './systemOrders.test-helpers';

const VALIANT = 'battlemechs/5-civil-war/standard/Valiant VLN-3T';
const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';
const QUASIMODO = 'battlemechs/6-dark-age/standard/Quasimodo QSM-3D';

it('switches a Blue Shield on, then takes its shots', () => {
  const battle = holdUntil(
    battleOf(COLOSSUS, QUASIMODO),
    GamePhase.WeaponAttack,
    opponentId,
  );
  expect(chooseCampaignAction(battle)).toEqual({
    kind: 'SwitchEquipment',
    unitId: opponentId,
    on: true,
  });
  const ordered = stepCampaignAutomation(battle);
  expect(chooseCampaignAction(ordered).kind).not.toBe('SwitchEquipment');
  expect(ordered.session.events.at(-1)?.type).toBe(
    GameEventType.EquipmentSwitched,
  );
});

it('plays whole battles with switched gear without stalling', () => {
  let battle = battleOf(COLOSSUS, QUASIMODO);
  for (
    let step = 0;
    battle.session.currentState.status === GameStatus.Active && step < 2000;
    step++
  )
    battle = stepCampaignAutomation(battle);
  expect(battle.session.currentState.status).not.toBe(GameStatus.Active);
});

it('lands a two-handed blow with a Zweihander pilot', async () => {
  const twoHanded = ({ session }: ICampaignBattle) =>
    session.events.some(
      ({ type, payload }) =>
        type === GameEventType.PhysicalAttackDeclared &&
        (payload as IPhysicalAttackDeclaredPayload).twoHandedZweihander,
    );
  const battle = await findBattle({
    needs: 'a two-handed blow',
    firstSeed: 1,
    seeds: 40,
    play: (seed) => {
      let live = battleOf(VALIANT, VALIANT, seed, ['zweihander']);
      while (
        live.session.currentState.status === GameStatus.Active &&
        live.session.currentState.turn < 12 &&
        !twoHanded(live)
      )
        live = stepCampaignAutomation(live);
      return live;
    },
    fits: twoHanded,
  });
  expect(battle.commands.at(-1)?.action).toMatchObject({
    kind: 'Physical',
    twoHandedZweihander: true,
  });
});
