import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';

import { CoopMissionDetails } from '../CoopMissionDetails';

it('identifies a watching game master once and keeps the full mission name', () => {
  const name = "Security Duty for Wolf's Dragoons at the North Pass";
  render(
    <CoopMissionDetails
      campaignId="campaign-1"
      watching
      encounterName={name}
      description="Co-op campaign mission."
    />,
  );
  const access = screen.getByRole('group', { name: 'Mission access' });
  expect(within(access).getByText('Game Master')).toBeVisible();
  expect(within(access).getByText('Watching')).toBeVisible();
  expect(screen.queryByText('Co-op campaign mission.')).toBeNull();
  expect(screen.getByRole('heading', { name })).toHaveAttribute('title', name);
});

it('keeps the campaign link, preview warning and real briefing for a playing guest', async () => {
  const user = userEvent.setup();
  render(
    <CoopMissionDetails
      campaignId="campaign 1"
      watching={false}
      description="Protect the convoy."
    />,
  );
  expect(screen.queryByRole('group', { name: 'Mission access' })).toBeNull();
  expect(screen.getByText('Protect the convoy.')).toBeVisible();
  const link = screen.getByRole('link', { name: 'Open campaign' });
  expect(link).toHaveAttribute('href', '/gameplay/campaigns/campaign%201');
  expect(link.querySelector('[data-icon-name="players"]')).toBeInTheDocument();
  const warning = screen.getByText(/Co-op missions may fail/);
  expect(warning).not.toBeVisible();
  await user.click(screen.getByText('Preview'));
  expect(warning).toBeVisible();
});

it('shows the recorded rule status beside its disclosure, keeping the version and values inside', async () => {
  const user = userEvent.setup();
  render(
    <CoopMissionDetails
      campaignId={null}
      watching={false}
      rules={{
        kind: 'recorded',
        rules: {
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 1,
          values: DEFAULT_HOUSE_RULES,
        },
      }}
    />,
  );
  const rules = screen.getByRole('region', {
    name: 'Rules Used in This Battle',
  });
  const row = within(rules).getByRole('heading', {
    name: 'Rules',
  }).parentElement!;
  expect(row.querySelector('[data-icon-name="book"]')).toBeInTheDocument();
  expect(within(row).getByText('Default')).toBeVisible();
  expect(within(rules).queryByText('MekStation v1')).toBeNull();
  await user.click(within(row).getByRole('button', { name: 'Show All Rules' }));
  expect(within(rules).getByText('MekStation v1')).toBeVisible();
  expect(within(rules).getByText('Using defaults')).toBeVisible();
  expect(within(rules).getByText('Used Replace')).toBeVisible();
});
