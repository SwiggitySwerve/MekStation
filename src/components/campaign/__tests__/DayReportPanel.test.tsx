import {
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { warNews } from '@/lib/campaign/warNews';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { DayReportPanel } from '../DayReportPanel';
import { useStarMap } from '../useStarMap';

/** While set, the star map cannot be fetched. */
let isOffline = false;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: () => !isOffline && actual.isStarMapLoaded(),
    loadStarMap: () =>
      isOffline ? Promise.reject(new Error('offline')) : actual.loadStarMap(),
  };
});

const NEARBY =
  'Nearby, Syrma, Summer, Mizar, Zebebelgenubi and Skye pass from the Lyran Commonwealth to the Federated Commonwealth Alliance.';
const HOME =
  'Your location, Galatea, passes from the Lyran Commonwealth to the Federated Commonwealth Alliance.';
const NOT_NEAR = 'No world near you changed hands.';

function createReport(
  date: string,
  overrides: Partial<DayReport> = {},
): DayReport {
  return {
    date: new Date(date),
    healedPersonnel: [],
    expiredContracts: [],
    costs: {
      salaries: new Money(0),
      maintenance: new Money(0),
      loanRepayment: new Money(0),
      total: new Money(0),
      personnelCount: 0,
      unitCount: 0,
    },
    turnoverDepartures: [],
    campaign: {
      finances: { balance: new Money(0) },
      missions: new Map(),
      currentSystemId: 'galatea',
    } as unknown as DayReport['campaign'],
    ...overrides,
  };
}

describe('DayReportPanel', () => {
  it('shows salaries and maintenance as their own icons', () => {
    const report = createReport('2025-01-01T00:00:00.000Z');
    render(
      <DayReportPanel
        reports={[
          {
            ...report,
            costs: {
              ...report.costs,
              salaries: new Money(10),
              maintenance: new Money(5),
              total: new Money(15),
            },
          },
        ]}
        onDismiss={jest.fn()}
      />,
    );
    const icon = (title: string) =>
      screen
        .getByTitle(title)
        .querySelector('[data-icon-name]')
        ?.getAttribute('data-icon-name');
    expect(icon('Salaries')).toBe('salary');
    expect(icon('Maintenance')).toBe('repair');
  });

  it('shows every bill of several days and their sum', () => {
    const day = (date: string, costs: Partial<DayReport['costs']>) => {
      const report = createReport(date);
      return { ...report, costs: { ...report.costs, ...costs } };
    };
    const food = {
      type: TransactionType.FoodAndHousing,
      amount: new Money(700),
    };
    const { container } = render(
      <DayReportPanel
        reports={[
          day('2025-01-31T00:00:00.000Z', {
            loanRepayment: new Money(30),
            total: new Money(30),
          }),
          day('2025-02-01T00:00:00.000Z', {
            loanRepayment: new Money(30),
            otherBills: [food],
            total: new Money(730),
          }),
        ]}
        onDismiss={jest.fn()}
      />,
    );
    const bills = container.textContent?.split('Per-Day Breakdown')[0];
    expect(bills).toContain('Loan Payment: 60');
    expect(bills).toContain('Food & Housing: 700');
    expect(bills).toContain('Total: 760');
    expect(bills).not.toContain('Salaries');
  });

  it('says which battles were not fought, for one day and for several', () => {
    const sentence = 'Nobody in Alpha Lance could deploy.';
    const report = createReport('2025-01-01T00:00:00.000Z', {
      battlesNotFought: [sentence],
    });
    const { rerender } = render(
      <DayReportPanel reports={[report]} onDismiss={jest.fn()} />,
    );
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.queryByText('Nothing notable happened.')).toBeNull();

    rerender(
      <DayReportPanel
        reports={[report, createReport('2025-01-02T00:00:00.000Z')]}
        onDismiss={jest.fn()}
      />,
    );
    // Once in the summary and once in that day's own row.
    expect(screen.getAllByText(sentence)).toHaveLength(2);
  });

  it('keeps the aggregate and shows only event days in collapsed per-day rows', () => {
    const firstReport = createReport('2025-01-01T00:00:00.000Z', {
      healedPersonnel: [
        {
          personId: 'person-1',
          personName: 'Alex Mercer',
          healedInjuries: ['arm'],
          returnedToActive: true,
        },
      ],
    });
    const eventlessReport = createReport('2025-01-02T00:00:00.000Z');
    const finalReport = createReport('2025-01-03T00:00:00.000Z', {
      expiredContracts: [
        {
          contractId: 'contract-1',
          contractName: 'Operation Thunder',
          previousStatus: 'ACTIVE' as never,
          newStatus: 'COMPLETED' as never,
        },
      ],
    });

    render(
      <DayReportPanel
        reports={[firstReport, eventlessReport, finalReport]}
        onDismiss={jest.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', {
        name: 'Day Report — 3 Days Processed',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatCampaignDate(firstReport.date), {
        selector: 'summary span',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatCampaignDate(finalReport.date), {
        selector: 'summary span',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(formatCampaignDate(eventlessReport.date), {
        selector: 'summary span',
      }),
    ).not.toBeInTheDocument();
    const eventDayRows = screen.getAllByRole('group').slice(1);
    expect(eventDayRows).toHaveLength(2);
    expect(eventDayRows[0]).not.toHaveAttribute('open');
    expect(eventDayRows[1]).not.toHaveAttribute('open');
    expect(
      within(eventDayRows[0]).getByText('Alex Mercer'),
    ).toBeInTheDocument();
    expect(
      within(eventDayRows[1]).getByText('Operation Thunder'),
    ).toBeInTheDocument();
  });

  it("sums one person's healing across several days in the summary", () => {
    const healed = (injury: string, returnedToActive: boolean) => ({
      personId: 'person-1',
      personName: 'Alex Mercer',
      healedInjuries: [injury],
      returnedToActive,
    });
    const day = (date: string, event: ReturnType<typeof healed>) =>
      createReport(date, { healedPersonnel: [event] });
    const first = day('2025-01-01T00:00:00.000Z', healed('arm', false));

    const { rerender } = render(
      <DayReportPanel
        reports={[first, day('2025-01-03T00:00:00.000Z', healed('leg', false))]}
        onDismiss={jest.fn()}
      />,
    );
    // The summary row comes before the two days' own rows.
    expect(screen.getAllByTitle('Injuries Healed')[0]).toHaveTextContent('2');

    rerender(
      <DayReportPanel
        reports={[first, day('2025-01-07T00:00:00.000Z', healed('leg', true))]}
        onDismiss={jest.fn()}
      />,
    );
    // Once in the summary and once in the last day's own row.
    expect(screen.getAllByTitle('Returned to Active Duty')).toHaveLength(2);
  });
});

describe('war news', () => {
  const war = () => createReport('3040-01-19T00:00:00.000Z');
  const quiet = () => createReport('3028-08-20T00:00:00.000Z');

  it('adds the news of the day once the map is there', async () => {
    render(<DayReportPanel reports={[war()]} onDismiss={jest.fn()} />);
    expect(await screen.findByText(NEARBY)).toBeInTheDocument();
    expect(screen.queryByText(NOT_NEAR)).toBeNull();
  });

  it('leaves a quiet day with nothing to tell', async () => {
    render(<DayReportPanel reports={[quiet()]} onDismiss={jest.fn()} />);
    await renderedWithMap();
    expect(screen.queryByTitle('News')).toBeNull();
    expect(screen.getByText('Nothing notable happened.')).toBeInTheDocument();
  });

  /** The report above the rows of the days. */
  const summaryOf = (container: HTMLElement): string =>
    container.textContent?.split('Per-Day Breakdown')[0] ?? '';

  it('gives each day of several its own news', async () => {
    const later = createReport('3059-09-30T00:00:00.000Z');
    render(<DayReportPanel reports={[war(), later]} onDismiss={jest.fn()} />);
    await screen.findAllByText(NEARBY);
    const [, first, second] = screen.getAllByRole('group');
    expect(within(first).getByText(NEARBY)).toBeInTheDocument();
    expect(within(second).queryByText(NEARBY)).toBeNull();
    expect(second).toHaveTextContent('to Clan Smoke Jaguar');
  });

  it('puts what concerns the company in the total, with its date', async () => {
    const { container } = render(
      <DayReportPanel reports={[war(), quiet()]} onDismiss={jest.fn()} />,
    );
    // Once in the total and once under its own day.
    expect(await screen.findAllByText(NEARBY)).toHaveLength(2);
    const total = summaryOf(container);
    expect(total).toContain(HOME);
    expect(total).toContain(NEARBY);
    expect(total).toContain('1/19/3040');
    expect(total).not.toContain('Elsewhere');
    expect(total).not.toContain('War news is listed');
    expect(total).not.toContain(NOT_NEAR);
    expect(total).not.toContain('Nothing notable happened.');
  });

  it('lists five lines of several days, oldest first, and counts the rest', async () => {
    const days = [
      '3040-01-19',
      '3049-08-17',
      '3059-09-30',
      '3075-09-15',
      '3081-11-30',
      '3103-03-13',
    ];
    const homes = [
      'galatea',
      'trelleborg',
      'luthien',
      'aea',
      'aconcagua',
      'galatea',
    ];
    const reports = days.map((day, index) => {
      const report = createReport(`${day}T00:00:00.000Z`);
      return {
        ...report,
        campaign: { ...report.campaign, currentSystemId: homes[index] },
      };
    });
    await loadStarMap();
    const mine = reports.flatMap((report) =>
      warNews(starMap(), report.date, report.campaign).filter(
        ({ concerns }) => concerns !== 'far',
      ),
    );
    expect(mine.length).toBeGreaterThan(5);
    const { container } = render(
      <DayReportPanel reports={reports} onDismiss={jest.fn()} />,
    );
    await screen.findByText(
      `And ${mine.length - 5} more under the days below.`,
    );
    const total = summaryOf(container);
    const at = mine.slice(0, 5).map(({ text }) => total.indexOf(text));
    expect(at.every((position) => position >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const { text } of mine.slice(5)) expect(total).not.toContain(text);
  });

  it('says that no near world changed when all the news is far away', async () => {
    const far = createReport('3030-01-14T00:00:00.000Z');
    const { container } = render(
      <DayReportPanel reports={[far, quiet()]} onDismiss={jest.fn()} />,
    );
    await screen.findByText(NOT_NEAR);
    expect(summaryOf(container)).not.toContain('Tsinghai');
  });

  /** The rows of the days, inside the closed breakdown. */
  const dayRows = (): HTMLElement[] => screen.getAllByRole('group').slice(1);

  it('keeps the days in one closed row that counts them', async () => {
    render(<DayReportPanel reports={[war(), quiet()]} onDismiss={jest.fn()} />);
    await screen.findAllByText(NEARBY);
    const [breakdown] = screen.getAllByRole('group');
    expect(breakdown).not.toHaveAttribute('open');
    expect(breakdown!.querySelector('summary')).toHaveTextContent(
      'Per-Day Breakdown1 day with news',
    );
    expect(breakdown!.querySelector('summary')).toHaveClass('min-h-11');
    expect(breakdown).toContainElement(dayRows()[0]!);
  });

  it('says on a closed day what is in it', async () => {
    const far = createReport('3030-01-14T00:00:00.000Z');
    const paid = createReport('3030-01-17T00:00:00.000Z');
    render(
      <DayReportPanel
        reports={[
          far,
          { ...paid, costs: { ...paid.costs, total: new Money(5) } },
          war(),
        ]}
        onDismiss={jest.fn()}
      />,
    );
    await screen.findAllByText(NEARBY);
    const rows = dayRows().map((group) => group.querySelector('summary')!);
    expect(rows.map((row) => row.textContent)).toEqual([
      '1/14/30301 distant world changed hands',
      '1/17/3030',
      '1/19/3040Your location, 122 nearby and 920 distant worlds changed hands',
    ]);
    for (const row of rows) {
      expect(row).toHaveClass('min-h-11');
      expect(row.firstElementChild).toHaveClass('w-20');
    }
    expect(
      screen.getByText('3 days with news', { exact: false }),
    ).toBeInTheDocument();
  });

  it.each([
    ['3075-09-15', 'aea', 'Your location changed hands'],
    ['3059-09-30', 'luthien', '3 nearby and 4 distant worlds changed hands'],
    [
      '3049-08-17',
      'trelleborg',
      'Your location and 1 distant world changed hands',
    ],
  ])('words the closed day %s at %s', async (date, home, words) => {
    const day = createReport(`${date}T00:00:00.000Z`);
    render(
      <DayReportPanel
        reports={[
          { ...day, campaign: { ...day.campaign, currentSystemId: home } },
          quiet(),
        ]}
        onDismiss={jest.fn()}
      />,
    );
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('stands the date of a line under it on a phone, in one width', async () => {
    render(<DayReportPanel reports={[war(), quiet()]} onDismiss={jest.fn()} />);
    const date = await screen.findAllByText('1/19/3040', {
      selector: 'span.sm\\:w-20',
    });
    expect(date[0]!.parentElement).toHaveClass('flex-col', 'sm:flex-row');
  });

  it('takes the indent off the rows, so icons stand under the title', async () => {
    render(<DayReportPanel reports={[war()]} onDismiss={jest.fn()} />);
    const row = (await screen.findByText(NEARBY)).closest('[title]')!;
    expect(row.parentElement).toHaveClass(
      '[&>[title]]:pl-0',
      '[&>[title]]:border-l-0',
    );
  });

  it('marks the news of your own world as yours', async () => {
    render(<DayReportPanel reports={[war()]} onDismiss={jest.fn()} />);
    const row = async (text: string) =>
      (await screen.findByText(text)).closest('[title]')!;
    expect(await row(HOME)).toHaveAttribute('title', 'Your world');
    expect(await row(HOME)).toHaveClass('font-semibold');
    expect(await row(NEARBY)).toHaveAttribute('title', 'News');
    expect(await row(NEARBY)).not.toHaveClass('font-semibold');
  });

  it('stands the news icon at the first line of its text', async () => {
    render(<DayReportPanel reports={[war()]} onDismiss={jest.fn()} />);
    expect((await screen.findByText(NEARBY)).closest('[title]')).toHaveClass(
      '*:self-start',
      'content-center',
    );
  });

  it('never saves the news', async () => {
    const day = war();
    render(<DayReportPanel reports={[day, quiet()]} onDismiss={jest.fn()} />);
    await screen.findAllByText(NEARBY);
    expect(day.news).toBeUndefined();
  });

  it('uses the campaign of its own day for each day', async () => {
    const after = createReport('3059-09-30T00:00:00.000Z');
    const atLuthien = {
      ...after,
      campaign: { ...after.campaign, currentSystemId: 'luthien' },
    };
    render(
      <DayReportPanel reports={[war(), atLuthien]} onDismiss={jest.fn()} />,
    );
    await screen.findAllByText(NEARBY);
    const [, , second] = screen.getAllByRole('group');
    expect(second).toHaveTextContent('Nearby, Jeronimo');
  });

  it('keeps saved news under its day and in the total', async () => {
    const rent = 'The rental has ended.';
    const day = { ...war(), news: [rent] };
    render(<DayReportPanel reports={[day, quiet()]} onDismiss={jest.fn()} />);
    await screen.findAllByText(NEARBY);
    const [, first] = screen.getAllByRole('group');
    expect(within(first).getByText(rent)).toBeInTheDocument();
    expect(screen.getAllByText(rent)).toHaveLength(2);
  });

  it('says nothing about war news over quiet days', async () => {
    const next = createReport('3028-08-21T00:00:00.000Z');
    render(<DayReportPanel reports={[quiet(), next]} onDismiss={jest.fn()} />);
    await renderedWithMap();
    expect(screen.queryByText(NOT_NEAR)).toBeNull();
    expect(screen.getByText('Nothing notable happened.')).toBeInTheDocument();
  });

  it('shows the report of a day advanced without the map', async () => {
    isOffline = true;
    const store = createCampaignStore();
    const campaign = createCampaign('Gray Dawn', 'mercenary');
    store.setState({
      campaign: {
        ...campaign,
        currentDate: new Date('3040-01-19T00:00:00.000Z'),
        currentSystemId: 'galatea',
        options: { ...campaign.options, planetAffectsParts: false },
      } as never,
    });
    const report = await store.getState().advanceDay();
    expect(report).not.toBeNull();
    expect(store.getState().campaign?.currentDate.toISOString()).toBe(
      '3040-01-20T00:00:00.000Z',
    );
    render(<DayReportPanel reports={[report!]} onDismiss={jest.fn()} />);
    await renderedWithMap();
    expect(
      screen.getByRole('button', { name: 'Dismiss report' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(NEARBY)).toBeNull();
    isOffline = false;
  });
});

/** Waits for a map load started after the panel's own to have settled. */
async function renderedWithMap(): Promise<void> {
  const { result } = renderHook(() => useStarMap());
  await waitFor(() => expect(result.current.map).not.toBe('loading'));
}
