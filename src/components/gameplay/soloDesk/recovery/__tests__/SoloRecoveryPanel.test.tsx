/**
 * The recovery section shows the server's quotes exactly and sends only the
 * chosen quote id after an explicit confirmation. The server prices, dates
 * and applies every order.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import '@testing-library/jest-dom';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';

import { SoloRecoveryPanel } from '../SoloRecoveryPanel';
import {
  CARE_ID,
  REST_ID,
  SERVICE_ID,
  careQuote,
  recoveryDesk,
  serviceQuote,
} from './soloRecoveryFixture';

function deferred() {
  let settle!: (saved: boolean) => void;
  const promise = new Promise<boolean>((resolve) => (settle = resolve));
  return { promise, settle };
}

function renderPanel(
  desk: ISoloOperationDesk = recoveryDesk,
  onRecover: (quoteId: string) => Promise<boolean> = jest.fn(() =>
    Promise.resolve(true),
  ),
  busy = false,
) {
  const view = render(
    <SoloRecoveryPanel desk={desk} busy={busy} onRecover={onRecover} />,
  );
  const update = (next: ISoloOperationDesk, nextBusy = false) =>
    view.rerender(
      <SoloRecoveryPanel desk={next} busy={nextBusy} onRecover={onRecover} />,
    );
  return { ...view, onRecover, update };
}

const choice = () => screen.getByTestId('recovery-choice');
const choose = (id: string) =>
  userEvent.selectOptions(choice() as HTMLSelectElement, id);

describe('SoloRecoveryPanel', () => {
  it('renders nothing without quotes or while an operation is open', () => {
    const { container, update } = renderPanel({
      ...recoveryDesk,
      recovery: undefined,
    });
    expect(container).toBeEmptyDOMElement();
    update({ ...recoveryDesk, recovery: [] });
    expect(container).toBeEmptyDOMElement();
    update({
      ...recoveryDesk,
      operation: { kind: 'playing', matchId: 'm-1', turn: 2, name: 'Raid' },
    });
    expect(container).toBeEmptyDOMElement();
  });

  it('offers quote ids grouped by category and stays optional', () => {
    renderPanel();
    const section = screen.getByTestId('solo-recovery');
    expect(
      within(section).getByRole('heading', { name: 'Between Missions' }),
    ).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Recovery Order' });
    expect(select).toHaveValue('');
    const groups = [...select.querySelectorAll('optgroup')].map((g) =>
      g.getAttribute('label'),
    );
    expect(groups).toEqual(['Service', 'Medical care', 'Rest']);
    const values = [...select.querySelectorAll('option')].map((o) => o.value);
    expect(values).toEqual(['', SERVICE_ID, CARE_ID, REST_ID]);
    expect(
      within(select).getByRole('option', {
        name: 'Rest the company (unavailable)',
      }),
    ).toBeInTheDocument();
    expect(within(section).getByText(/skip this to deploy/i)).toBeVisible();
    expect(screen.queryByTestId('confirm-recovery')).not.toBeInTheDocument();
  });

  it('shows the server quote and confirms it with the cost and time', async () => {
    const { onRecover } = renderPanel();
    await choose(SERVICE_ID);
    const details = screen.getByTestId('recovery-details');
    expect(within(details).getByText('Restore 12 armor points')).toBeVisible();
    expect(within(details).getByText('18,500 C-bills')).toBeVisible();
    expect(within(details).getByText('900 C-bills')).toBeVisible();
    expect(within(details).getByText('980,600 C-bills')).toBeVisible();
    expect(within(details).getByText('3 days')).toBeVisible();
    expect(
      within(details).getByText(
        `${formatCampaignDate('3025-02-02')} → ${formatCampaignDate('3025-02-05')}`,
      ),
    ).toBeVisible();
    expect(
      within(details).getByText(
        `Contract offers refresh on ${formatCampaignDate('3025-02-05')}`,
        { exact: false },
      ),
    ).toBeVisible();
    const armor = within(details).getByTestId('recovery-stock-armor-pt');
    expect(armor).toHaveTextContent('Use 4 of 4 on hand');
    expect(armor).toHaveTextContent('Buy 8 · 1,600 C-bills');
    expect(
      within(details).getByTestId('recovery-stock-ac20-ammo'),
    ).toHaveTextContent('Use 1 of 2 on hand · No purchase');
    const readiness = within(details).getByTestId('recovery-readiness-u-atlas');
    expect(readiness).toHaveTextContent('Atlas');
    expect(readiness).toHaveTextContent('Ready');
    expect(readiness).toHaveTextContent('Armor and ammo full');
    const confirm = screen.getByTestId('confirm-recovery');
    expect(confirm).toHaveAccessibleName('Pay 18,500 C-bills and spend 3 days');
    expect(onRecover).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(onRecover).toHaveBeenCalledWith(SERVICE_ID);
  });

  it('names the pilot and labels a free order by its time', async () => {
    renderPanel();
    await choose(CARE_ID);
    const details = screen.getByTestId('recovery-details');
    expect(within(details).getByText('Ana Ruiz')).toBeVisible();
    expect(within(details).getByText('No charge')).toBeVisible();
    expect(
      within(details).getByTestId('recovery-readiness-u-atlas'),
    ).toHaveTextContent('Ana heals 1 of 2 wounds');
    expect(screen.getByTestId('confirm-recovery')).toHaveAccessibleName(
      'Spend 7 days',
    );
  });

  it('explains a blocked order and never sends it', async () => {
    const { onRecover } = renderPanel();
    await choose(REST_ID);
    expect(screen.getByText('No pilot needs rest.')).toBeVisible();
    const confirm = screen.getByTestId('confirm-recovery');
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription(/no pilot needs rest/i);
    await userEvent.click(confirm);
    expect(onRecover).not.toHaveBeenCalled();
  });

  it('locks while busy and sends one order per confirmation', async () => {
    const pending = deferred();
    const onRecover = jest.fn(() => pending.promise);
    const { update } = renderPanel(recoveryDesk, onRecover);
    await choose(SERVICE_ID);
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    update(recoveryDesk, true);
    expect(choice()).toBeDisabled();
    expect(screen.getByTestId('confirm-recovery')).toBeDisabled();
    expect(screen.getByTestId('confirm-recovery')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await act(async () => pending.settle(false));
    update(recoveryDesk);
    expect(onRecover).toHaveBeenCalledTimes(1);
  });

  it('keeps the order after a failed reply so the same quote can be retried', async () => {
    const onRecover = jest
      .fn<Promise<boolean>, [string]>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    renderPanel(recoveryDesk, onRecover);
    await choose(SERVICE_ID);
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    await waitFor(() =>
      expect(screen.getByTestId('recovery-outcome')).toHaveTextContent(
        /not confirmed/i,
      ),
    );
    expect(choice()).toHaveValue(SERVICE_ID);
    expect(screen.getByTestId('recovery-details')).toBeVisible();
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    expect(onRecover).toHaveBeenNthCalledWith(2, SERVICE_ID);
  });

  it('warns about a possible saved charge and drops the warning when the order is replaced', async () => {
    const { update } = renderPanel(recoveryDesk, async () => false);
    await choose(SERVICE_ID);
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    const status = screen.getByTestId('recovery-outcome');
    await waitFor(() =>
      expect(status).toHaveTextContent(/may already be saved/i),
    );
    update({
      ...recoveryDesk,
      head: { kind: 'snapshot', version: 2 },
      balance: serviceQuote.balanceAfter,
      currentDate: serviceQuote.endsOn,
      recovery: [careQuote],
    });
    expect(status).toBeEmptyDOMElement();
    expect(choice()).toHaveValue('');
  });

  it('distinguishes two machines of the same model by their current pilots', async () => {
    const first = recoveryDesk.units.find(
      (row) => row.unit.unitId === 'u-atlas',
    )!;
    const second = {
      ...first,
      unit: { ...first.unit, unitId: 'u-second', pilotId: 'p-kai' },
    };
    const twin = {
      ...serviceQuote,
      id: 'f'.repeat(64),
      unitId: 'u-second',
      readiness: [{ ...serviceQuote.readiness[0], unitId: 'u-second' }],
    };
    renderPanel({
      ...recoveryDesk,
      units: [first, second],
      recovery: [serviceQuote, twin],
    });
    expect(
      within(choice()).getByRole('option', { name: /Atlas.*Ana Ruiz/ }),
    ).toHaveValue(SERVICE_ID);
    await choose(twin.id);
    expect(
      within(choice()).getByRole('option', { name: /Atlas.*Kai Moreno/ }),
    ).toHaveValue(twin.id);
    expect(screen.getByTestId('recovery-readiness-u-second')).toHaveTextContent(
      'Kai Moreno',
    );
  });

  it('confirms success from the fresh desk and clears the choice', async () => {
    const pending = deferred();
    const onRecover = jest.fn(() => pending.promise);
    const { update } = renderPanel(recoveryDesk, onRecover);
    await choose(SERVICE_ID);
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    const fresh: ISoloOperationDesk = {
      ...recoveryDesk,
      currentDate: serviceQuote.endsOn,
      balance: serviceQuote.balanceAfter,
      head: { kind: 'snapshot', version: 2 },
      recovery: [{ ...careQuote, id: 'd'.repeat(64) }],
    };
    update(fresh);
    await act(async () => pending.settle(true));
    const outcome = screen.getByTestId('recovery-outcome');
    expect(outcome).toHaveAttribute('role', 'status');
    expect(outcome).toHaveTextContent('Full service: Atlas AS7-D complete');
    expect(outcome).toHaveTextContent(formatCampaignDate('3025-02-05'));
    expect(outcome).toHaveTextContent('980,600 C-bills');
    expect(choice()).toHaveValue('');
    expect(choice()).toHaveFocus();
    expect(screen.queryByTestId('confirm-recovery')).not.toBeInTheDocument();
  });

  it('keeps the success message when no further order is offered', async () => {
    const onRecover = jest.fn(() => Promise.resolve(true));
    const { update } = renderPanel(recoveryDesk, onRecover);
    await choose(SERVICE_ID);
    await userEvent.click(screen.getByTestId('confirm-recovery'));
    await waitFor(() => expect(choice()).toHaveValue(''));
    update({ ...recoveryDesk, recovery: [] });
    expect(screen.getByTestId('recovery-outcome')).toHaveTextContent(
      'complete',
    );
    expect(screen.queryByTestId('recovery-choice')).not.toBeInTheDocument();
    expect(screen.getByTestId('recovery-outcome')).toHaveFocus();
  });

  it('drops a choice the fresh desk no longer offers instead of sending it', async () => {
    const { onRecover, update } = renderPanel();
    await choose(SERVICE_ID);
    update({ ...recoveryDesk, recovery: [careQuote] });
    expect(choice()).toHaveValue('');
    expect(screen.queryByTestId('confirm-recovery')).not.toBeInTheDocument();
    expect(onRecover).not.toHaveBeenCalled();
  });
});
