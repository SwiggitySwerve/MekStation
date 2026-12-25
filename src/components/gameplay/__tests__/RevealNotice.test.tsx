import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IFogContact } from '@/types/gameplay/FogView';

import { Facing, GameSide } from '@/types/gameplay';
import { makeToken } from '@/utils/gameplay/__tests__/combatProjectionShared/fixtures';

import { RevealNotice } from '../RevealNotice';

const told = (q: number, more: Partial<IFogContact> = {}): IFogContact => ({
  detail: 'identified',
  seen: false,
  turn: 2,
  told: true,
  lastKnown: { position: { q, r: 0 }, facing: Facing.North },
  ...more,
});
const token = (id: string, name: string) =>
  makeToken({ unitId: id, name, side: GameSide.Opponent });
const TOKENS = [token('red-1', 'Warhammer WHM-6R'), token('red-2', 'Contact')];

function show(
  contacts: Readonly<Record<string, IFogContact>> = {},
  locatedUnitIds: ReadonlySet<string> = new Set(['red-1', 'red-2']),
) {
  const onShow = jest.fn();
  const notice = (now: Readonly<Record<string, IFogContact>>) => (
    <RevealNotice
      contacts={now}
      tokens={TOKENS}
      locatedUnitIds={locatedUnitIds}
      onShow={onShow}
    />
  );
  const { rerender } = render(notice(contacts));
  return { onShow, tell: (now: typeof contacts) => rerender(notice(now)) };
}
const notice = () => screen.queryByTestId('reveal-notice');

describe('the notice that the game master showed a unit', () => {
  it('names the unit, and shows it on the map once', () => {
    const { tell, onShow } = show();
    expect(notice()).not.toBeInTheDocument();
    tell({ 'red-1': told(1) });
    expect(notice()).toHaveTextContent(
      'The game master shows you a unit: Warhammer',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show on Map' }));
    expect(onShow).toHaveBeenCalledWith('red-1');
    tell({ 'red-1': told(1) });
    expect(notice()).not.toBeInTheDocument();
  });

  it('gives no design away that the player was not told', () => {
    const { tell } = show();
    tell({ 'red-1': told(1, { detail: 'contact' }) });
    expect(notice()).toHaveTextContent('The game master shows you a unit');
    expect(notice()).not.toHaveTextContent('Warhammer');
  });

  it('offers no way to a unit the map cannot show, as in the 3D view', () => {
    const { tell } = show({}, new Set());
    tell({ 'red-1': told(1) });
    expect(notice()).toHaveTextContent('Warhammer');
    expect(screen.queryByRole('button', { name: 'Show on Map' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(notice()).not.toBeInTheDocument();
  });

  it('is not news what the battle opened with', () => {
    const { tell } = show({ 'red-1': told(1) });
    expect(notice()).not.toBeInTheDocument();
    // Told again after the unit moved on.
    tell({ 'red-1': told(4) });
    expect(notice()).toBeInTheDocument();
  });

  it('says nothing of a unit in sight, and goes when it comes into sight', () => {
    const { tell } = show();
    const { told: _told, ...inSight } = told(1, { seen: true });
    tell({ 'red-1': inSight });
    expect(notice()).not.toBeInTheDocument();
    tell({ 'red-1': told(2) });
    expect(notice()).toBeInTheDocument();
    tell({ 'red-1': inSight });
    expect(notice()).not.toBeInTheDocument();
  });

  it('goes through several units one by one', () => {
    const { tell, onShow } = show();
    tell({ 'red-1': told(1), 'red-2': told(2) });
    expect(notice()).toHaveTextContent('1 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(notice()).not.toHaveTextContent('of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Show on Map' }));
    expect(onShow.mock.calls).toEqual([['red-2']]);
    expect(notice()).not.toBeInTheDocument();
  });
});
