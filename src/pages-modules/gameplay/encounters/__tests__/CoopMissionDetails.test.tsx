import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';

import { CoopMissionDetails } from '../CoopMissionDetails';

it('keeps one full mission heading while a watching game master toggles Preview', async () => {
  const user = userEvent.setup();
  const name = "Security Duty for Wolf's Dragoons at the North Pass";
  const css = readFileSync(
    join(__dirname, '../CoopMissionDetails.module.css'),
    'utf8',
  );
  render(<style>{css}</style>);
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
  const heading = screen.getByRole('heading', { name });
  expect(heading).toHaveAttribute('title', name);
  expect(heading).toHaveStyle({
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  });
  const preview = screen.getByText('Preview');
  await user.click(preview);
  expect(screen.getByText(/Co-op missions may fail/)).toBeVisible();
  expect(screen.getByText(name)).toBe(heading);
  expect(heading).toHaveStyle({ whiteSpace: 'normal' });
  await user.click(preview);
  expect(screen.getByText(/Co-op missions may fail/)).not.toBeVisible();
  expect(screen.getByText(name)).toBe(heading);
  expect(heading).toHaveStyle({ whiteSpace: 'nowrap' });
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

it('reveals the entire warning inside the scrolling details when opened', () => {
  render(
    <div data-battle-scroll="">
      <CoopMissionDetails campaignId="one" watching={false} />
    </div>,
  );
  const warning = screen.getByText(/Co-op missions may fail/);
  const body = warning.closest<HTMLElement>('[data-battle-scroll]')!;
  const details = warning.closest('details')!;
  jest
    .spyOn(body, 'getBoundingClientRect')
    .mockReturnValue({ top: 10, bottom: 100 } as DOMRect);
  jest
    .spyOn(warning, 'getBoundingClientRect')
    .mockReturnValue({ top: 90, bottom: 170 } as DOMRect);
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(body.scrollTop).toBe(70);
});

it('reveals Preview on collapse only while it still has keyboard focus', () => {
  render(
    <div data-battle-scroll="">
      <CoopMissionDetails campaignId="one" watching={false} />
    </div>,
  );
  const summary = screen.getByText('Preview').closest('summary')!;
  const body = summary.closest<HTMLElement>('[data-battle-scroll]')!;
  const details = summary.closest('details')!;
  jest
    .spyOn(body, 'getBoundingClientRect')
    .mockReturnValue({ top: 50, bottom: 140 } as DOMRect);
  jest
    .spyOn(summary.closest('[data-battle-row]')!, 'getBoundingClientRect')
    .mockReturnValue({ top: 5, bottom: 50 } as DOMRect);
  body.scrollTop = 90;
  summary.focus();
  fireEvent(details, new Event('toggle'));
  expect(body.scrollTop).toBe(45);

  screen.getByRole('link', { name: 'Open campaign' }).focus();
  body.scrollTop = 90;
  fireEvent(details, new Event('toggle'));
  expect(body.scrollTop).toBe(90);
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
  const title = within(rules).getByRole('heading', {
    name: 'Rules',
  });
  expect(title).toHaveClass('font-semibold');
  expect(screen.getByText('Co-op')).toHaveClass('font-semibold');
  const row = title.parentElement!;
  expect(row.querySelector('[data-icon-name="book"]')).toBeInTheDocument();
  expect(within(row).getByText('Default')).toBeVisible();
  expect(within(rules).queryByText('MekStation v1')).toBeNull();
  await user.click(within(row).getByRole('button', { name: 'Show All Rules' }));
  expect(within(rules).getByText('MekStation v1')).toBeVisible();
  expect(within(rules).getByText('Using defaults')).toBeVisible();
  expect(within(rules).getByText('Used Replace')).toBeVisible();
});
