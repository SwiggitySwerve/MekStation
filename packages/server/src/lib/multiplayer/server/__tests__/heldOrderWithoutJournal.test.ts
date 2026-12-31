/**
 * A battle begun before the journal is played on from the match log. The
 * server's own commands still go through the journal path there, so one of them
 * can be saved and then held back by an outage. Such a battle must send it
 * later and go on, like any other.
 */
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay';

import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';

let battle: CrewBattle;

/** Opened without a journal, then served by a process that keeps one. */
async function openWithoutJournal(teams: boolean): Promise<void> {
  battle = await CrewBattle.open({ teams, authority: false });
  _setCombatJournalAuthorityModeForTests('enabled');
  await battle.restart();
  expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
  for (const player of ['host', 'guest', 'ally', ...(teams ? ['rival'] : [])])
    await battle.join(player);
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const outage = () =>
  jest.spyOn(battle.store, 'isCapabilityDbAvailable').mockReturnValue(false);

/** The server saves one command while the journal is out of reach. */
async function saveDuringOutage(command: () => Promise<unknown>) {
  const before = await battle.store.getEvents(CREW_MATCH);
  const offline = outage();
  await command();
  offline.mockRestore();
  const saved = await battle.store.getEvents(CREW_MATCH);
  expect(saved).toHaveLength(before.length + 1);
  expect(battle.host.getSessionForTests().events).toHaveLength(before.length);
  return saved;
}

const deviceChange = () =>
  expect(battle.host.recordDeviceChange('guest')).rejects.toThrow(
    'could not be recorded',
  );

async function expectToGoOn(): Promise<void> {
  expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe('active');
  expect(battle.host.getSessionForTests().events.map(({ id }) => id)).toEqual(
    (await battle.store.getEvents(CREW_MATCH)).map(({ id }) => id),
  );
}

it('sends a held device change before the next order and carries that out', async () => {
  await openWithoutJournal(true);
  const saved = await saveDuringOutage(deviceChange);
  expect(
    refusals(await battle.order('host', { kind: 'AdvancePhase' })),
  ).toEqual([]);
  const stored = await battle.store.getEvents(CREW_MATCH);
  expect(stored.slice(0, saved.length)).toEqual(saved);
  expect(stored.length).toBeGreaterThan(saved.length);
  await expectToGoOn();
});

it('refuses an order while the saved one is held and does not end the battle', async () => {
  await openWithoutJournal(true);
  const saved = await saveDuringOutage(deviceChange);
  const offline = outage();
  const answers = refusals(
    await battle.order('host', { kind: 'AdvancePhase' }),
  );
  offline.mockRestore();
  expect(answers).toEqual(['STORE_FAILURE: Unable to save the command.']);
  expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe('active');
  expect(await battle.store.getEvents(CREW_MATCH)).toEqual(saved);
});

it('goes on after a held handover whose player came back', async () => {
  await openWithoutJournal(false);
  fakeTimeouts();
  const saved = await saveDuringOutage(() => battle.lose('ally'));
  expect(saved.at(-1)?.type).toBe(GameEventType.UnitControlChanged);
  await battle.join('ally');
  expect(
    refusals(await battle.order('host', { kind: 'AdvancePhase' })),
  ).toEqual([]);
  await expectToGoOn();
});

it('refuses to give a mission up while the saved handover is held', async () => {
  await openWithoutJournal(false);
  fakeTimeouts();
  const saved = await saveDuringOutage(() => battle.lose('ally'));
  const live = battle.host.getSessionForTests();
  const offline = outage();
  const answers = refusals(
    await battle.order('host', { kind: 'ForfeitMatch' }),
  );
  offline.mockRestore();
  expect(answers).toEqual(['STORE_FAILURE: Unable to save the command.']);
  expect(battle.host.getSessionForTests()).toBe(live);
  expect(await battle.store.getEvents(CREW_MATCH)).toEqual(saved);
});

it('shows a returning player nothing of the saved order before the battle has it', async () => {
  await openWithoutJournal(true);
  const saved = await saveDuringOutage(deviceChange);
  const offline = outage();
  const { frames } = await battle.join('ally');
  offline.mockRestore();
  expect(JSON.stringify(frames)).not.toContain(saved.at(-1)!.id);
  await battle.order('host', { kind: 'AdvancePhase' });
  expect(JSON.stringify(frames)).toContain(saved.at(-1)!.id);
});
