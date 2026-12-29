import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

import { SoloOperationsScreen } from '../SoloOperationsScreen';
import { respond } from './jsonReply.test-support';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  useTacticalSettingsStore.getState().resetToDefaults();
});

const button = (name: string) => screen.getByRole('button', { name });

async function mountBattle() {
  useTacticalSettingsStore.getState().setAutomaticSteps(false);
  const battle = soloPlayerView(open({ mapRadius: 5 }));
  const {
    id: matchId,
    config: { campaignId },
  } = battle.session;
  const onOpen = jest.fn();
  const saved = jest.fn(async () => respond({ battle }));
  const send = jest.fn(async () =>
    respond({ error: 'Order refused. Reload the battle.' }, 409),
  );
  const request = jest.fn();
  request.mockImplementation(async (url: string, options?: RequestInit) => {
    if (!String(url).includes('/solo')) return respond({}, 404);
    return options?.method === 'POST' ? send() : saved();
  });
  globalThis.fetch = request;
  render(
    <SoloOperationsScreen
      campaignId={campaignId!}
      matchId={matchId}
      onOpen={onOpen}
    />,
  );
  await screen.findByTestId('hex-grid');
  return { saved, send, onOpen };
}

it('keeps campaign actions on one icon row and restores the triggering action on cancel', async () => {
  const { send, onOpen } = await mountBattle();
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(button('Campaign'));
  const launch = button('Finish with AI');
  const row = launch.closest('[data-battle-row]');
  expect(row).toBeInTheDocument();
  for (const [name, icon] of [
    ['Finish with AI', 'quick'],
    ['Concede Battle', 'concede'],
    ['Return to Campaign', 'campaign'],
  ]) {
    const action = button(name);
    expect(row).toContainElement(action);
    expect(action).toHaveAttribute('title', name);
    expect(action).toHaveAttribute('data-battle-action');
    expect(action.textContent).toBe('');
    expect(action.querySelector('svg')).toHaveAttribute('data-icon-name', icon);
  }
  const rules = screen.getByRole('region', {
    name: 'Rules Frozen for This Battle',
  });
  const summary = within(rules)
    .getByRole('heading', { name: 'Rules' })
    .closest('[data-battle-row]');
  expect(summary).toContainElement(button('Show All Rules'));
  expect(summary).toHaveTextContent(/\d+ changed/);
  expect(within(rules).getByText(/Ranged penalty/)).not.toBeVisible();
  expect(rules).not.toHaveTextContent('MekStation v');
  fireEvent.click(button('Show All Rules'));
  expect(
    within(rules).getByRole('list', { name: 'Changed Rules' }),
  ).toHaveTextContent('Ranged penalty');
  expect(rules).toHaveTextContent('MekStation v');
  fireEvent.click(launch);
  expect(button('Cancel')).toHaveFocus();
  expect(
    screen.getByRole('group', { name: 'Finish with AI?' }),
  ).toHaveTextContent(/cannot take control back/i);
  fireEvent.keyDown(button('Cancel'), { key: 'Escape' });
  expect(launch).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(button('Return to Campaign'));
  expect(onOpen).toHaveBeenCalledWith();
});

it('keeps the map after a rejected command and puts reload in the one battle message list', async () => {
  const { send, saved } = await mountBattle();
  const map = screen.getByTestId('hex-grid');
  fireEvent.click(screen.getByTestId('sp-advance-phase-button'));
  const reload = await screen.findByRole('button', {
    name: 'Reload Saved State',
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('hex-grid')).toBe(map);
  const messages = screen.getByRole('list', { name: 'Battle messages' });
  const error = within(messages).getByRole('alert');
  expect(error).toHaveTextContent('Order refused. Reload the battle.');
  expect(error).toContainElement(reload);
  expect(reload).toHaveAttribute('data-battle-action');
  expect(reload.textContent).toBe('');
  expect(reload.querySelector('svg')).toHaveAttribute(
    'data-icon-name',
    'refresh',
  );
  fireEvent.click(reload);
  await screen.findByTestId('hex-grid');
  expect(saved).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Order refused. Reload the battle.')).toBeNull();
});
