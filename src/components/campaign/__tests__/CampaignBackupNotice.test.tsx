import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaignBackupInfo } from '@/types/campaign/CampaignBackup';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { useCampaignSharedLogStore } from '@/stores/campaign/campaignSharedLog';
import {
  loadCampaignBackup,
  restoreCampaignBackup,
} from '@/stores/campaign/correctCountedBattle';

import {
  CampaignBackupNotice,
  CampaignBackupPanel,
} from '../CampaignBackupNotice';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/stores/campaign/correctCountedBattle', () => ({
  loadCampaignBackup: jest.fn(),
  restoreCampaignBackup: jest.fn(),
}));

const backup: ICampaignBackupInfo = {
  file: '/data/campaign-backups/c1.json.gz',
  madeAt: '2026-12-25T10:00:00.000Z',
  version: 9,
  lost: {
    backTo: '3025-01-05T00:00:00.000Z',
    from: '3025-02-01T00:00:00.000Z',
    battleIds: ['m1'],
    recountedBattleIds: [],
    balanceChange: -5,
    transactions: 2,
    pilots: [],
    units: [],
    missions: [],
  },
};
const load = jest.mocked(loadCampaignBackup);
const restore = jest.mocked(restoreCampaignBackup);

beforeEach(() => {
  useCampaignDamageStore.setState({ damaged: {} });
  load.mockReset().mockResolvedValue(backup);
  restore.mockReset().mockResolvedValue(undefined);
  useCampaignSharedLogStore.setState({ made: { c1: backup } });
});

it('says where the backup is and goes back only after asking', async () => {
  const user = userEvent.setup();
  render(<CampaignBackupNotice campaignId="c1" />);
  expect(screen.getByRole('status')).toHaveTextContent(backup.file);

  await user.click(screen.getByTestId('restore-backup'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(
    `goes back to ${formatCampaignDate('3025-01-05')}, as the backup has it`,
  );
  expect(dialog).toHaveTextContent(
    'Everything that happened in it since the backup is lost',
  );
  expect(restore).not.toHaveBeenCalled();
  await user.click(screen.getByTestId('restore-backup-confirm'));
  expect(restore).toHaveBeenCalledWith('c1', 9);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('keeps the question open and says why going back failed', async () => {
  const user = userEvent.setup();
  restore.mockRejectedValue(new Error('The campaign has changed since.'));
  render(<CampaignBackupNotice campaignId="c1" />);
  await user.click(screen.getByTestId('restore-backup'));
  await user.click(await screen.findByTestId('restore-backup-confirm'));
  expect(
    await screen.findByText('The campaign has changed since.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('shows the options panel only for a campaign with a backup', async () => {
  load.mockResolvedValue(null);
  const { container, unmount } = render(
    <CampaignBackupPanel campaignId="c2" />,
  );
  await act(async () => undefined);
  expect(container).toBeEmptyDOMElement();
  unmount();
  load.mockResolvedValue(backup);
  render(<CampaignBackupPanel campaignId="c1" />);
  expect(await screen.findByTestId('campaign-backup-panel')).toHaveTextContent(
    backup.file,
  );
});

/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
it('keeps the backup location but closes an open restore when the campaign becomes read only', async () => {
  const user = userEvent.setup();
  render(<CampaignBackupNotice campaignId="c1" />);
  await user.click(screen.getByTestId('restore-backup'));
  expect(await screen.findByTestId('restore-backup-confirm')).toBeVisible();
  act(() => noteCampaignBlocked('c1'));
  expect(screen.getByRole('status')).toHaveTextContent(backup.file);
  expect(screen.queryByTestId('restore-backup-confirm')).toBeNull();
  expect(screen.queryByTestId('restore-backup')).toBeNull();
  expect(restore).not.toHaveBeenCalled();
});
