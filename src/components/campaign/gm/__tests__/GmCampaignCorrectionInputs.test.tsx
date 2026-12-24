/**
 * The GM chooses what a correction does: which finance entry to reverse and
 * how much of it, how many days to advance, and why.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';
import { TransactionType } from '@/types/campaign/Transaction';

import type { GmCampaignUpdate } from '../GmCampaignInterventionControlPlane.helpers';

import { GmCampaignInterventionControlPlane } from '../GmCampaignInterventionControlPlane';

const DATE = new Date('3025-02-02T00:00:00.000Z');

function campaignWithEntries(): ICampaign {
  return {
    ...createCampaign('Correction Co.', 'mercenary', {
      startingFunds: 1_000_000,
    }),
    currentDate: DATE,
    finances: {
      balance: new Money(1_000_000),
      transactions: [
        {
          id: 'tx-payout',
          type: TransactionType.ContractPayment,
          amount: new Money(5_000),
          date: DATE,
          description: 'Contract payout',
        },
        {
          id: 'tx-gantry',
          type: TransactionType.Expense,
          amount: new Money(1_200),
          date: DATE,
          description: 'Gantry rental',
        },
      ],
    },
  };
}

/** Holds the campaign the way the page's store does: each apply replaces it. */
function renderLedger(
  initial: ICampaign,
  onApply: (updates: GmCampaignUpdate) => void = () => {},
): void {
  function Harness(): React.ReactElement {
    const [campaign, setCampaign] = useState(initial);
    return (
      <GmCampaignInterventionControlPlane
        campaign={campaign}
        onApplyCampaignUpdate={(updates) => {
          onApply(updates);
          setCampaign((current) => ({ ...current, ...updates }) as ICampaign);
        }}
      />
    );
  }
  render(<Harness />);
}

function type(testId: string, value: string): void {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
}

function preview(): void {
  fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
}

async function approve(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
}

describe('GM ledger corrections chosen by the GM', () => {
  beforeEach(() => {
    useCampaignRosterStore.getState().reset();
  });

  it('refunds the chosen charge in full by default, and a second correction also applies', async () => {
    const applied: GmCampaignUpdate[] = [];
    renderLedger(campaignWithEntries(), (updates) => applied.push(updates));

    type('gm-ledger-entry', 'tx-gantry');
    type('gm-ledger-reason', 'Billed twice');
    preview();

    expect(
      screen.getByTestId('gm-ledger-preview-net-effect'),
    ).toHaveTextContent(
      '1,000,000.00 C-bills -> 1,001,200.00 C-bills (+1,200.00 C-bills)',
    );
    expect(screen.getByTestId('gm-ledger-preview-date')).toHaveTextContent(
      '3025-02-02 -> 3025-02-02',
    );
    expect(applied).toHaveLength(0);
    await approve();

    type('gm-ledger-entry', 'tx-gantry');
    type('gm-ledger-amount', '200');
    preview();
    await approve();

    expect(applied).toHaveLength(2);
    expect(applied[1].finances?.balance.amount).toBe(1_001_400);
    expect(applied[1].finances?.transactions).toHaveLength(4);
    expect(screen.getByTestId('gm-ledger-player-log')).toHaveTextContent(
      'Funds corrected by +1,200.00 C-bills.',
    );
    expect(screen.getByTestId('gm-ledger-player-log')).toHaveTextContent(
      'Funds corrected by +200.00 C-bills.',
    );
    expect(screen.getByTestId('gm-ledger-private-log')).toHaveTextContent(
      'Billed twice',
    );
  });

  it('takes back an income, and reversing that correction returns it', async () => {
    const applied: GmCampaignUpdate[] = [];
    renderLedger(campaignWithEntries(), (updates) => applied.push(updates));

    type('gm-ledger-entry', 'tx-payout');
    type('gm-ledger-reason', 'Contract voided');
    preview();
    await approve();
    expect(applied[0].finances?.balance.amount).toBe(995_000);

    const correction = applied[0].finances?.transactions.at(-1);
    type('gm-ledger-entry', correction?.id ?? '');
    preview();
    await approve();
    expect(applied[1].finances?.balance.amount).toBe(1_000_000);
  });

  it.each(['', '0', '-5', 'ten', '0.001'])(
    'refuses the amount "%s"',
    (amount) => {
      renderLedger(campaignWithEntries());
      type('gm-ledger-reason', 'Because');
      type('gm-ledger-amount', amount);
      preview();

      expect(screen.getByTestId('gm-ledger-input-error')).toHaveTextContent(
        'Enter an amount greater than zero.',
      );
      expect(screen.queryByTestId('gm-ledger-preview-panel')).toBeNull();
    },
  );

  it.each(['', '0', '-1', '1.5', 'two', '366'])('refuses "%s" days', (days) => {
    renderLedger(campaignWithEntries());
    type('gm-ledger-correction-type', 'time');
    type('gm-ledger-reason', 'Because');
    type('gm-ledger-days', days);
    preview();

    expect(screen.getByTestId('gm-ledger-input-error')).toHaveTextContent(
      'Enter a whole number of days from 1 to 365.',
    );
    expect(screen.queryByTestId('gm-ledger-preview-panel')).toBeNull();
  });

  it('refuses a correction without a reason', () => {
    renderLedger(campaignWithEntries());
    preview();

    expect(screen.getByTestId('gm-ledger-input-error')).toHaveTextContent(
      'Write a reason for this correction.',
    );
    expect(screen.queryByTestId('gm-ledger-preview-panel')).toBeNull();
  });

  it('advances the number of days the GM enters and says so', async () => {
    const applied: GmCampaignUpdate[] = [];
    renderLedger(campaignWithEntries(), (updates) => applied.push(updates));

    type('gm-ledger-correction-type', 'time');
    type('gm-ledger-days', '5');
    type('gm-ledger-reason', 'Waiting on parts');
    preview();

    expect(
      screen.getByTestId('gm-ledger-preview-time-effect'),
    ).toHaveTextContent('3025-02-02 -> 3025-02-07 (5 days)');
    expect(
      screen.getByTestId('gm-ledger-preview-net-effect'),
    ).toHaveTextContent('1,000,000.00 C-bills ->');
    await approve();

    expect(applied[0].currentDate?.toISOString()).toBe(
      '3025-02-07T00:00:00.000Z',
    );
    expect(screen.getByTestId('gm-ledger-player-log')).toHaveTextContent(
      'Campaign time corrected by 5 days.',
    );
  });

  it('lists the upkeep a jump charges before it is approved', async () => {
    const campaign = campaignWithEntries();
    const root = {
      id: campaign.rootForceId,
      name: 'Command',
      subForceIds: [],
      unitIds: ['unit-1', 'unit-2'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
    };
    const applied: GmCampaignUpdate[] = [];
    renderLedger(
      {
        ...campaign,
        forces: new Map([[root.id, root]]),
      },
      (updates) => applied.push(updates),
    );

    type('gm-ledger-correction-type', 'time');
    type('gm-ledger-days', '3');
    type('gm-ledger-reason', 'Waiting on parts');
    preview();
    const costs = screen.getByTestId('gm-ledger-preview-costs').textContent;
    const net = screen.getByTestId('gm-ledger-preview-net-effect').textContent;
    await approve();

    const charged =
      1_000_000 - (applied[0].finances?.balance.amount ?? Number.NaN);
    expect(charged).toBeGreaterThan(0);
    const amount = `-${charged.toLocaleString('en-US', { minimumFractionDigits: 2 })} C-bills`;
    expect(costs).toContain(amount);
    expect(net).toContain(`(${amount})`);
  });

  it('clears a preview when an input changes', () => {
    renderLedger(campaignWithEntries());
    type('gm-ledger-reason', 'Billed twice');
    preview();
    expect(screen.getByTestId('gm-ledger-preview-panel')).toBeInTheDocument();

    type('gm-ledger-amount', '10');

    expect(screen.queryByTestId('gm-ledger-preview-panel')).toBeNull();
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();
  });

  it('offers no reversal when the campaign has no transactions', () => {
    renderLedger(createCampaign('Empty Co.', 'mercenary'));

    expect(screen.getByTestId('gm-ledger-no-entries')).toHaveTextContent(
      'no transactions',
    );
    expect(screen.queryByTestId('gm-ledger-entry')).toBeNull();
    expect(
      screen.queryByRole('option', { name: 'Funds Entry Reversal' }),
    ).toBeNull();
  });
});
