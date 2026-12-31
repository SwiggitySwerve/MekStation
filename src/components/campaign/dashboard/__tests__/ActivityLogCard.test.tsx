import { fireEvent, render, screen, within } from '@testing-library/react';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { Tabs } from '@/components/ui/Tabs';

import { ActivityLogCard } from '../CampaignDashboardActivityCards';
import { FinancesCard } from '../CampaignDashboardSummaryCards';

const HIRED = 'Hired Ari Chen for 5,000 C-bills';

function showLog(): void {
  render(
    <ActivityLogCard
      campaignId="campaign-1"
      feed={{
        source: 'authoritative',
        status: 'ready',
        entries: [
          {
            ordinal: 0,
            occurredAt: '3025-01-01T00:00:00.000Z',
            campaignDay: 1,
            category: 'personnel',
            message: HIRED,
            actorPlayerId: 'gm-1',
          },
        ],
        viewerSeat: 'gm',
      }}
      rows={[
        { id: 'hire-1', campaignDay: 1, category: 'personnel', message: HIRED },
      ]}
    />,
  );
}

/** jsdom has no layout: how wide the row is, what it holds, how far it is moved. */
function layOutRow(clientWidth: number, scrollWidth: number): void {
  jest
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockReturnValue(clientWidth);
  jest
    .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
    .mockReturnValue(scrollWidth);
}

afterEach(() => jest.restoreAllMocks());

it('keeps every kind of activity in one row that scrolls sideways', () => {
  showLog();
  const row = screen.getByRole('tablist', { name: 'Kind of Activity' });
  expect(row).toHaveClass('overflow-x-auto');
  expect(row).not.toHaveClass('flex-wrap');
  const tabs = screen.getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    'Battle',
    'Personnel',
    'Medical',
    'Finances',
    'Acquisitions',
    'Technical',
    'Travel',
  ]);
  // A chosen tab keeps its height, so its word stays level with the others.
  for (const tab of tabs)
    expect(tab).toHaveClass(
      'shrink-0',
      'border-b-2',
      'rounded-none',
      'text-sm',
      ...CONTROL_HEIGHT.split(' '),
    );

  fireEvent.click(screen.getByRole('tab', { name: 'Personnel' }));
  expect(
    within(screen.getByRole('tabpanel', { name: 'Personnel' })).getByTestId(
      'activity-log-entry-hire-1',
    ),
  ).toHaveTextContent('Ari Chen for 5,000');
});

it('marks the chosen kind in the colours of every other row of tabs', () => {
  showLog();
  render(
    <Tabs
      idBase="other"
      label="Other"
      tabs={[{ id: 'one', label: 'One' }]}
      active="one"
      onChange={() => undefined}
    />,
  );
  /** The classes that colour a tab, without its line width and text size. */
  const colours = (name: string): string[] =>
    screen
      .getByRole('tab', { name })
      .className.split(' ')
      .filter((part) => /^(border|text)-(?!b-|sm$)/.test(part));
  expect(colours('One')).toHaveLength(2);
  expect(colours('Battle')).toEqual(colours('One'));
});

it('writes the entries and the empty line in the size of the tabs', () => {
  showLog();
  expect(screen.getByRole('tab', { name: 'Battle' })).toHaveClass('text-sm');
  expect(screen.getByTestId('activity-log-empty')).toHaveClass('text-sm');

  fireEvent.click(screen.getByRole('tab', { name: 'Personnel' }));
  // The shared row is written smaller; the list around it sets the size.
  expect(
    screen.getByTestId('activity-log-entry-hire-1').parentElement,
  ).toHaveClass('*:text-sm', '*:leading-5');
});

it('fades only the edge of the row behind which more kinds wait', () => {
  layOutRow(324, 500);
  showLog();
  const row = screen.getByRole('tablist');
  const faded = () =>
    ['mask-l-from-[calc(100%-3rem)]', 'mask-r-from-[calc(100%-3rem)]'].filter(
      (name) => row.classList.contains(name),
    );
  expect(faded()).toEqual(['mask-r-from-[calc(100%-3rem)]']);

  row.scrollLeft = 90;
  fireEvent.scroll(row);
  expect(faded()).toEqual([
    'mask-l-from-[calc(100%-3rem)]',
    'mask-r-from-[calc(100%-3rem)]',
  ]);

  row.scrollLeft = 176;
  fireEvent.scroll(row);
  expect(faded()).toEqual(['mask-l-from-[calc(100%-3rem)]']);
});

it('fades nothing where every kind fits', () => {
  layOutRow(686, 686);
  showLog();
  expect(screen.getByRole('tablist').className).not.toContain('mask-');
});

it('moves through the kinds with the arrow keys and never scrolls the page by itself', () => {
  const reveal = jest.fn();
  Element.prototype.scrollIntoView = reveal;
  try {
    showLog();
    // The card stands below the fold, so showing it must not move the page.
    expect(reveal).not.toHaveBeenCalled();
    const battle = screen.getByRole('tab', { name: 'Battle' });
    battle.focus();
    fireEvent.keyDown(battle, { key: 'ArrowRight' });
    const personnel = screen.getByRole('tab', { name: 'Personnel' });
    expect(personnel).toHaveFocus();
    expect(personnel).toHaveAttribute('aria-selected', 'true');
    expect(battle).toHaveAttribute('tabindex', '-1');
    expect(reveal.mock.contexts).toEqual([personnel]);
    fireEvent.keyDown(personnel, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Travel' })).toHaveFocus();
  } finally {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  }
});

it('draws the link to the whole log like the link to the ledger', () => {
  showLog();
  render(
    <FinancesCard
      campaignId="campaign-1"
      summary={{
        balanceFormatted: '0 C-bills',
        dailyCost: {
          perDay: [],
          total: 0,
          bills: [],
          unknownRunningCosts: 0,
          runwayDays: Infinity,
        },
      }}
    />,
  );
  const log = screen.getByRole('link', { name: 'View Full Log' });
  expect(log).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/log');
  expect(log.className).toBe(
    screen.getByRole('link', { name: 'View Ledger' }).className,
  );
  expect(log.querySelector('svg')).not.toBeNull();
});
