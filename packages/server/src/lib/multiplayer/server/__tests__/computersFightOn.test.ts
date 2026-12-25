/**
 * One person against several computers: the battle needs nobody else, and once
 * the person is out of it the server plays it to its end.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { GameSide, GameStatus } from '@/types/gameplay';
import { sidesStanding } from '@/utils/gameplay/battleSides';

import {
  CREW_MATCH,
  refusals,
  type CrewBattle,
} from './coopUnitControl.test-helpers';
import { openSeated } from './seatedMatch.test-helpers';

const { Player } = GameSide;
let battle: CrewBattle;

const SMALL = { mapRadius: 4, turnLimit: 5 };

/** The computer plays every seat that has no name here. */
async function open(...match: Parameters<typeof openSeated>): Promise<void> {
  battle = await openSeated(...match);
  jest.useRealTimers();
}

afterEach(async () => {
  await battle.dispose();
  jest.restoreAllMocks();
});

const playerFights = () => sidesStanding(battle.state).includes(Player);

/** The person passes with their unit and ends each phase. */
async function playOn(done: () => boolean): Promise<void> {
  for (let order = 0; order < 200 && !done(); order += 1) {
    const unitId = battle.activeUnitId;
    // A person does not press this fast; the limit is not what is tested.
    battle.host.releaseConnection('host-connection');
    const answer = unitId
      ? await battle.pass('host', unitId)
      : await battle.order('host', { kind: 'AdvancePhase' });
    expect(refusals(answer)).toEqual([]);
  }
  expect(done()).toBe(true);
}

async function expectEnded(): Promise<void> {
  expect(battle.state.status).toBe(GameStatus.Completed);
  expect(await battle.ended()).toBe(true);
  expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe(
    'completed',
  );
  expect(battle.state.result?.winner).not.toBe(Player);
}

it('is fought to its end by one person against three computers', async () => {
  await open('ffa-4', ['host', null, null, null], SMALL);
  expect(battle.host.isPausedForReconnect()).toBe(false);
  await playOn(() => battle.state.status === GameStatus.Completed);
  await expectEnded();
  const sides = new Set(
    Object.values(battle.state.units).map(({ side }) => side),
  );
  expect(sides.size).toBe(4);
});

it('goes on to its end by itself when the person concedes', async () => {
  await open('ffa-4', ['host', null, null, null], SMALL);
  await playOn(() => battle.state.turn > 1);
  const answer = await battle.order('host', { kind: 'Concede', side: Player });
  expect(refusals(answer)).toEqual([]);
  await battle.host.whenIdle();
  await expectEnded();
});

it('lets a page join while the computers fight on', async () => {
  await open('ffa-4', ['host', null, null, null], { ...SMALL, mapRadius: 8 });
  await battle.order('host', { kind: 'Concede', side: Player });
  const socket = await battle.join('host');
  expect(socket.kinds()).toContain('ReplayEnd');
  expect(battle.state.status).toBe(GameStatus.Active);
  await battle.host.whenIdle();
  await expectEnded();
});

it('fights on when the person who conceded closes the page', async () => {
  await open('ffa-4', ['host', null, null, null], SMALL);
  await battle.order('host', { kind: 'Concede', side: Player });
  await battle.drop('host');
  await battle.host.whenIdle();
  await expectEnded();
});

it('waits for the person who is left when another concedes', async () => {
  await open('ffa-4', ['guest', 'host', null, null], SMALL);
  const answer = await battle.order('guest', { kind: 'Concede', side: Player });
  expect(refusals(answer)).toEqual([]);
  expect(playerFights()).toBe(false);
  const { turn, phase, status } = battle.state;
  expect([turn, phase, status]).toEqual([1, 'initiative', GameStatus.Active]);
});
