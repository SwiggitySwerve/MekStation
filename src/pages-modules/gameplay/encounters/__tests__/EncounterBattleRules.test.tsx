import {
  renderHook,
  act,
  waitFor,
  render,
  screen,
} from '@testing-library/react';

import { CORE_RULES } from '@/constants/scenario/battleSetupRules';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';

import {
  EncounterBattleRules,
  useEncounterBattleRules,
} from '../EncounterBattleRules';

const data = {
  campaignId: 'test campaign',
  encounterId: 'enc',
  selection: {
    ...DEFAULT_HOUSE_RULES_DRAFT,
    revision: 1,
    overrides: { rangedPenaltyPerWound: 0 },
  },
};
function serve(value: unknown, ok = true) {
  return { ok, json: async () => value } as Response;
}
afterEach(() => {
  jest.restoreAllMocks();
});
it('displays the reviewed campaign choice and replaces it on a fresh review', async () => {
  const transport = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(serve(data))
    .mockResolvedValueOnce(
      serve({
        ...data,
        selection: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 2 },
      }),
    );
  const { result } = renderHook(() =>
    useEncounterBattleRules('enc', {
      campaignId: 'test campaign',
      conflict: false,
    }),
  );
  expect(result.current.ready).toBe(false);
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(transport).toHaveBeenCalledWith(
    '/api/encounters/enc/battle-rules?campaignId=test+campaign',
    expect.objectContaining({ cache: 'no-store' }),
  );
  expect(result.current.review).toEqual(data);
  const { rerender } = render(
    <EncounterBattleRules {...result.current} chosen={[]} />,
  );
  expect(screen.getByRole('list', { name: 'Changed Rules' })).toHaveTextContent(
    /ranged penalty per pilot wound/i,
  );
  act(() => result.current.refresh());
  expect(result.current.ready).toBe(false);
  await waitFor(() =>
    expect(result.current.review?.selection.revision).toBe(2),
  );
  rerender(<EncounterBattleRules {...result.current} chosen={[]} />);
  expect(screen.getByText(/using defaults/i)).toBeInTheDocument();
  rerender(
    <EncounterBattleRules {...result.current} chosen={[CORE_RULES[0].id]} />,
  );
  expect(screen.queryByText(/using defaults/i)).toBeNull();
  expect(screen.getByText(CORE_RULES[0].label)).toBeInTheDocument();
});
it('never reuses a response for a different encounter', async () => {
  let finish!: (value: Response) => void;
  const held = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  jest
    .spyOn(globalThis, 'fetch')
    .mockReturnValueOnce(held)
    .mockResolvedValueOnce(serve({ ...data, encounterId: 'next' }));
  const { result, rerender } = renderHook(
    (id: string) =>
      useEncounterBattleRules(id, {
        campaignId: 'test campaign',
        conflict: false,
      }),
    { initialProps: 'enc' },
  );
  rerender('next');
  await waitFor(() => expect(result.current.review?.encounterId).toBe('next'));
  await act(async () => {
    finish(serve(data));
    await held;
  });
  expect(result.current.review?.encounterId).toBe('next');
});
it.each([
  {},
  { ...data, encounterId: 'wrong' },
  { ...data, campaignId: 'forged' },
  { ...data, privatePreset: 'hidden' },
  { ...data, selection: DEFAULT_HOUSE_RULES_DRAFT },
])('refuses an invalid or mismatched review %#', async (value) => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(serve(value));
  const { result } = renderHook(() =>
    useEncounterBattleRules('enc', {
      campaignId: 'test campaign',
      conflict: false,
    }),
  );
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(result.current.ready).toBe(false);
  expect(result.current.review).toBeUndefined();
});
it('does not fetch rules for a standalone or conflicting launch', () => {
  const transport = jest.spyOn(globalThis, 'fetch');
  const { result, rerender } = renderHook(
    (conflict: boolean) =>
      useEncounterBattleRules('enc', { campaignId: null, conflict }),
    { initialProps: false },
  );
  expect(result.current.ready).toBe(true);
  expect(result.current.review).toBeUndefined();
  rerender(true);
  expect(result.current.ready).toBe(false);
  expect(result.current.error).toMatch(/different campaign/i);
  expect(transport).not.toHaveBeenCalled();
});
