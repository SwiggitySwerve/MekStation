/** The prisoners card against the real campaign store. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';

import { PrisonersCard } from '../PrisonersCard';

function Connected(): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return campaign ? <PrisonersCard campaign={campaign} /> : null;
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  useCampaignStore().getState().createCampaign('Gray Dawn', 'mercenary');
});

it('shows nothing without prisoners', () => {
  const { container } = render(<Connected />);
  expect(container).toBeEmptyDOMElement();
});

it('asks before releasing, and pays an accepted ransom', () => {
  const captive = {
    faction: 'Kurita',
    capturedOn: '3025-01-01',
    matchId: 'match-1',
    contractId: 'contract-1',
    willingToDefect: false,
  };
  useCampaignStore()
    .getState()
    .updateCampaign({
      prisoners: [
        { ...captive, id: 'a', name: 'Kai Ward' },
        { ...captive, id: 'b', name: 'Victor Liao' },
      ],
      prisonerRansomOffer: {
        prisonerIds: ['b'],
        amount: 5000,
        offeredOn: '3025-01-01',
      },
    });
  const balance = () =>
    useCampaignStore().getState().campaign!.finances.balance.amount;
  const before = balance();
  render(<Connected />);
  expect(screen.queryByRole('button', { name: 'Recruit' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Accept Ransom' }));
  expect(balance() - before).toBe(5000);
  expect(screen.queryByText('Victor Liao')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Release' }));
  expect(screen.getByText('Kai Ward')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Release Prisoner' }));
  expect(screen.queryByTestId('prisoners-card')).toBeNull();
});

it('shows who is a bondsman, and offers service only to those who are', () => {
  const captive = {
    faction: 'Wolf',
    capturedOn: '3025-01-01',
    matchId: 'match-1',
    contractId: 'contract-1',
    willingToDefect: false,
  };
  const today = useCampaignStore().getState().campaign!.currentDate;
  useCampaignStore()
    .getState()
    .updateCampaign({
      prisoners: [
        { ...captive, id: 'a', name: 'Aidan', bondsmanFrom: '2000-01-01' },
        {
          ...captive,
          id: 'b',
          name: 'Marthe',
          bondsmanFrom: `${today.getUTCFullYear() + 1}-01-01`,
        },
      ],
    });
  render(<Connected />);
  expect(screen.getByText('Bondsman')).toBeInTheDocument();
  expect(screen.getByText('Becoming Bondsman')).toBeInTheDocument();
  expect(screen.getByText('Held / Capacity: 0 / 100')).toBeInTheDocument();
  expect(
    screen.getAllByRole('button', { name: 'Take Into Service' }),
  ).toHaveLength(1);
});

const overcrowd = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `Captive ${index}`,
    faction: 'Kurita',
    capturedOn: '3025-01-01',
    matchId: 'match-1',
    contractId: 'contract-1',
    willingToDefect: false,
  }));

const askOverflow = () =>
  useCampaignStore()
    .getState()
    .updateCampaign({
      prisoners: overcrowd(102),
      prisonerCustody: {
        decision: {
          kind: 'overflow',
          openedOn: '3025-01-06',
          freeIds: ['p0', 'p1'],
          executeIds: ['p0'],
        },
      },
    });

it('shows held against capacity and asks before executing', () => {
  askOverflow();
  render(<Connected />);
  expect(screen.getByText('Held / Capacity: 102 / 100')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Free 2 Prisoners' }),
  ).toBeInTheDocument();
  const held = () => useCampaignStore().getState().campaign!.prisoners!.length;

  fireEvent.click(screen.getByRole('button', { name: 'Execute 1 Prisoner' }));
  expect(held()).toBe(102);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Execution' }));
  expect(held()).toBe(101);
  expect(screen.getByRole('status')).toHaveTextContent(
    '1 prisoner was executed.',
  );
});

it.each([
  [true, 'falls and the company loses 1 reputation.'],
  [false, 'nothing more follows.'],
])(
  'names the price of an execution, standing tracked: %s',
  (trackFactionStanding, price) => {
    const { options } = useCampaignStore().getState().campaign!;
    useCampaignStore()
      .getState()
      .updateCampaign({ options: { ...options, trackFactionStanding } });
    askOverflow();
    render(<Connected />);
    const matter = screen.getByTestId('prisoner-matter');
    expect(matter).toHaveTextContent(price);
    expect(/reputation/.test(matter.textContent!)).toBe(trackFactionStanding);
  },
);

it.each([
  {
    eventType: PrisonerEventType.LETTER,
    text: 'A prisoner requests to write a letter to family.',
    courses: ['Refuse the Letter', 'Read It and Send It'],
  },
  {
    eventType: PrisonerEventType.PLOTTING,
    text: 'Guards overhear prisoners plotting something.',
    courses: ['Keep Watching', 'Hire Extra Guards', 'Crack Down'],
  },
])(
  'describes the $eventType matter without deciding it',
  ({ eventType, text, courses }) => {
    useCampaignStore()
      .getState()
      .updateCampaign({
        prisoners: overcrowd(1),
        prisonerCustody: {
          decision: { kind: 'event', openedOn: '3025-01-06', eventType },
        },
      });
    render(<Connected />);
    expect(screen.getByTestId('prisoner-matter')).toHaveTextContent(
      `${text} Unanswered, the first course is taken at the next check.`,
    );
    for (const name of courses) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  },
);

it('offers a co-op guest no buttons', () => {
  askOverflow();
  useCampaignStore()
    .getState()
    .updateCampaign({
      coopSession: { mode: 'guest' } as ICampaign['coopSession'],
    });
  render(<Connected />);
  expect(screen.getByTestId('prisoner-matter')).toBeInTheDocument();
  expect(screen.queryAllByRole('button')).toEqual([]);
});
