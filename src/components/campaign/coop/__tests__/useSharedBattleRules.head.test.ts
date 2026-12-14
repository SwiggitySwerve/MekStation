/**
 * A re-read of the shared rules keeps the GM's edit head identity while the
 * head is the same campaign head, so a held review stays valid; any moved
 * head arrives as the new value.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SoloHead } from '@/types/campaign/SoloCampaign';

import { postBattleRules } from '../sharedBattleRulesClient';
import { useSharedBattleRules } from '../useSharedBattleRules';

jest.mock('../sharedBattleRulesClient', () => ({
  postBattleRules: jest.fn(),
}));

const post = postBattleRules as jest.MockedFunction<typeof postBattleRules>;
const TARGET = { campaignId: 'c1', sessionId: 's1', wireToken: 't1' };
const BRANCH: SoloHead = {
  kind: 'head',
  branchId: 'root',
  revision: 7,
  effectiveGeneration: 2,
};
const SNAPSHOT: SoloHead = { kind: 'snapshot', version: 4 };
const reread = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function view(editHead: SoloHead | null, awaitingCount = 0): SharedRulesView {
  return {
    campaignId: 'c1',
    sessionId: 's1',
    editHead,
    selection: {
      baseId: 'mekstation',
      baseVersion: 1,
      overrides: {},
      revision: 1,
    },
    status: 'active',
    offerId: null,
    reviewed: true,
    awaitingCount,
  } as SharedRulesView;
}

async function readTwice(first: SoloHead | null, second: SoloHead | null) {
  post.mockResolvedValueOnce({ ok: true, view: view(first) });
  const { result } = renderHook(() => useSharedBattleRules(TARGET, 0));
  await waitFor(() => expect(result.current.view).toBeDefined());
  const held = result.current.view?.editHead;
  post.mockResolvedValueOnce({ ok: true, view: view(second, 2) });
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.view?.awaitingCount).toBe(2));
  return { held, next: result.current.view?.editHead };
}

afterEach(() => post.mockReset());

it.each([
  ['branch', BRANCH],
  ['snapshot', SNAPSHOT],
])('keeps an unchanged %s head identity across a re-read', async (_, head) => {
  const { held, next } = await readTwice(head, reread(head));
  expect(next).toBe(held);
});

it.each([
  ['branch', { ...BRANCH, branchId: 'other' }],
  ['revision', { ...BRANCH, revision: 8 }],
  ['generation', { ...BRANCH, effectiveGeneration: 3 }],
  ['kind', SNAPSHOT],
])('replaces a head whose %s moved', async (_, moved) => {
  const second = reread(moved as SoloHead);
  const { held, next } = await readTwice(BRANCH, second);
  expect(next).toBe(second);
  expect(next).not.toBe(held);
});

it('replaces a snapshot head at another version', async () => {
  const second: SoloHead = { kind: 'snapshot', version: 5 };
  const { next } = await readTwice(SNAPSHOT, second);
  expect(next).toBe(second);
});

it('drops the head when edit authority lapses and issues a fresh one on return', async () => {
  const lapsed = await readTwice(BRANCH, null);
  expect(lapsed.next).toBeNull();
  const returned = reread(BRANCH);
  const back = await readTwice(null, returned);
  expect(back.next).toBe(returned);
});
