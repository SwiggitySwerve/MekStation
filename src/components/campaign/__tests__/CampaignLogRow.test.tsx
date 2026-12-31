/** What a log line says after its icon starts like a sentence. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';

import { CampaignLogRow } from '../CampaignLogRow';

it('starts with a capital when the icon says the first word', () => {
  render(
    <CampaignLogRow
      entry={{
        category: 'finances',
        message: 'Contract fulfilled: hold the line',
      }}
    />,
  );
  expect(screen.getByText('Fulfilled: hold the line')).toBeVisible();
  expect(screen.getByText('Contract')).toHaveClass('sr-only');
});

// Without its icons and their tooltips a row still tells what happened.
it.each([
  ['Hired Ari Chen for 5,000 C-bills', 'Hired Ari Chen for 5,000'],
  ['Rook is now a veteran and gained Dodge.', 'Rook veteran · Dodge'],
  ['Monthly payment 2 for contract Garrison Duty', 'Month 2 Garrison Duty'],
  ['Monthly overhead (5% of salary)', 'Month · 5% of salary'],
  ['Daily salaries for 5 personnel', 'Day 5'],
  ['Daily costs: 3,025 C-bills', 'Daily costs 3,025'],
  ['Loan disbursement: 9 C-bills', 'Loan received 9'],
  [
    'Maintenance check of Atlas AS7-D: rolled 8, needed 6 (tech +1). Passed; quality is now D.',
    'Atlas AS7-D 8 6 (tech +1) quality is now D',
  ],
  [
    'Rook has deserted. Paid 9 C-bills on leaving.',
    'Rook deserted 9 on leaving',
  ],
  ['Spent 4,000 C-bills — fuel (balance 9 C-bills)', '4,000 — fuel ( 9 )'],
])('shows %s', (message, seen) => {
  const { container } = render(
    <CampaignLogRow entry={{ category: 'personnel', message }} />,
  );
  const shown = container.cloneNode(true) as HTMLElement;
  shown.querySelectorAll('.sr-only').forEach((word) => word.remove());
  expect(shown.textContent?.replace(/\s+/g, ' ').trim()).toBe(seen);
  // A screen reader and a search still get the stored sentence.
  const read = container.cloneNode(true) as HTMLElement;
  read.querySelectorAll('[aria-hidden]').forEach((word) => word.remove());
  const letters = (text: string) => text.replace(/[\s.,:;]/g, '');
  expect(letters(read.textContent ?? '')).toContain(letters(message));
});

it('writes a stored date as the campaign pages do', () => {
  render(
    <CampaignLogRow
      entry={{
        category: 'acquisitions',
        message: 'Bought Atlas AS7-D, arrives 3025-03-02',
      }}
    />,
  );
  expect(
    screen.getByTitle(
      `Bought Atlas AS7-D, arrives ${formatCampaignDate('3025-03-02')}`,
    ),
  ).toBeVisible();
});

it('leaves the stored sentence whole around a word that is seen', () => {
  render(
    <CampaignLogRow
      entry={{ category: 'technical', message: 'Rook set ready by the GM.' }}
    />,
  );
  expect(screen.getByTitle('Rook set ready by the GM.').textContent).toContain(
    'Rook set ready by the GM.',
  );
});

it('starts a battle with its result only where a list asks for it', () => {
  const entry = {
    category: 'battle',
    message: 'Battle recorded for "Raid": victory, 4 pilots, 4 units',
  } as const;
  const icons = (list: Element) =>
    Array.from(list.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    );
  expect(icons(render(<CampaignLogRow entry={entry} />).container)).toEqual([
    'swords',
    'trophy',
  ]);
  expect(
    icons(render(<CampaignLogRow entry={entry} resultFirst />).container),
  ).toEqual(['trophy']);
});
