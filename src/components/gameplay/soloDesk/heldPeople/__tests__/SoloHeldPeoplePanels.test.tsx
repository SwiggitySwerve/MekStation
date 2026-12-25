import { fireEvent, render, screen } from '@testing-library/react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { SoloHeldPeoplePanels } from '../SoloHeldPeoplePanels';

const captured: ISoloOperationDesk['captured'] = {
  people: [
    {
      pilotId: 'p1',
      name: 'Ada Voss',
      faction: 'Liao',
      capturedOn: '3025-01-01',
      asked: false,
      buyBackPrice: 25_000,
    },
  ],
};
const one = {
  faction: 'Liao',
  capturedOn: '3025-01-01',
  willingToDefect: false,
  woundsLeft: 0,
  bondsman: false,
  asked: false,
};
const prisoners: ISoloOperationDesk['prisoners'] = {
  prisoners: [
    { ...one, id: 'a', name: 'Kai Ward', asked: true },
    { ...one, id: 'b', name: 'Lin Tse', willingToDefect: true },
  ],
  offer: { prisonerIds: ['a'], amount: 5000, offeredOn: '3025-01-01' },
  guarded: 2,
  places: 2,
};

function show(desk: Partial<ISoloOperationDesk>, busy = false) {
  const onDecide = jest.fn();
  const { container } = render(
    <SoloHeldPeoplePanels
      desk={{ balance: 25_000, ...desk } as ISoloOperationDesk}
      busy={busy}
      onDecide={onDecide}
    />,
  );
  return { container, onDecide };
}

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

it('sends each choice by name and asks before a release', () => {
  const { onDecide } = show({ captured, prisoners });
  click('Buy Back Ada Voss');
  click('Accept Ransom');
  click('Recruit');
  fireEvent.click(screen.getAllByRole('button', { name: 'Release' })[0]);
  expect(onDecide).toHaveBeenCalledTimes(3);
  click('Release Prisoner');
  expect(onDecide.mock.calls.map(([choice]) => choice)).toEqual([
    { kind: 'BuyBack', pilotId: 'p1' },
    { kind: 'AcceptRansom', offeredOn: '3025-01-01' },
    { kind: 'Recruit', prisonerId: 'b' },
    { kind: 'Release', prisonerId: 'a' },
  ]);
});

it('takes no payment the company cannot afford', () => {
  show({ captured, balance: 24_999 });
  screen.getByText('Not enough funds');
  expect(
    screen.getByRole('button', { name: 'Buy Back Ada Voss' }),
  ).toBeDisabled();
});

it('holds every button while an order is under way, and is empty without anyone', () => {
  show({ captured, prisoners }, true);
  for (const button of screen.getAllByRole('button'))
    expect(button).toBeDisabled();
  expect(show({}).container.childElementCount).toBe(0);
});
