/** The real call: a battle result the full storage refused, offered again once there is room. */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const result = {
  matchId: 'm1',
  contractId: null,
  scenarioId: 's',
} as unknown as ICombatOutcome;

/** The queued battle results a reload of the page finds. */
function queuedAfterReload(): string[] {
  resetCampaignStore();
  return getCampaignStore()
    .getState()
    .pendingBattleOutcomes.map(({ matchId }) => matchId);
}

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCampaignStore();
});

/** Refuses every write that makes a stored text longer; returns how to undo it. */
function fillStorage(): () => void {
  const write = Storage.prototype.setItem;
  const spy = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (value.length > (this.getItem(key)?.length ?? 0) + 5) {
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      }
      write.call(this, key, value);
    });
  return () => spy.mockRestore();
}

it.each([
  ['right after', () => undefined],
  [
    'after a flag was set and taken back',
    () => {
      getCampaignStore().setState({ dayAdvanceInFlight: true });
    },
  ],
])('is stored when it is offered again %s', (_when, between) => {
  const store = getCampaignStore();
  store.getState().createCampaign('Full Co.', 'mercenary');
  const makeRoom = fillStorage();
  expect(() => store.getState().enqueueOutcome(result)).toThrow();
  try {
    between();
  } catch {
    // Refused too.
  }
  // Still no room: it must not count as handed over.
  expect(() => store.getState().enqueueOutcome(result)).toThrow();

  makeRoom();
  store.getState().enqueueOutcome(result);

  expect(queuedAfterReload()).toEqual(['m1']);
});

it.each([
  ['removed', () => localStorage.removeItem('campaign-store')],
  ['cleared', () => localStorage.clear()],
])('is stored again when it is offered after the copy was %s', (_how, lose) => {
  const store = getCampaignStore();
  store.getState().createCampaign('Full Co.', 'mercenary');
  store.getState().enqueueOutcome(result);
  lose();

  store.getState().enqueueOutcome(result);

  expect(queuedAfterReload()).toEqual(['m1']);
});
