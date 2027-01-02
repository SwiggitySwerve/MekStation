import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { GameSide } from '@/types/gameplay';

import { WorkshopView } from '../../miniatureWorkshop/WorkshopView';
import { MechPosture } from '../../tabletop/mechMesh';
import { paintedPalette } from '../../tabletop/mechPalette';
import { AppearanceSelect } from '../AppearanceSelect';
import { ForcePaint, ForcePaintSummary } from '../ForcePaint';
import { FACTION_PAINTS, TEAM_PAINT } from '../paint';
import { setMiniaturePaint } from '../preferences';

beforeEach(() => setMiniaturePaint(TEAM_PAINT));

const select = () => screen.getByRole('combobox', { name: 'Force Paint' });
const choose = (value: string) =>
  fireEvent.change(select(), { target: { value } });

it('pairs each team and preset sample with its visible pigment name and its own outline', () => {
  render(<ForcePaint />);
  expect(screen.getByText('Force Paint')).not.toHaveClass('sr-only');
  expect(select()).toHaveAccessibleDescription(
    /autosaves in this browser only.*rings show teams/i,
  );
  const header = within(screen.getByText('Force Paint').parentElement!);
  const team = paintedPalette(GameSide.Player, false, TEAM_PAINT);
  for (const colors of [{ code: 'team', ...team }, ...FACTION_PAINTS]) {
    choose(colors.code);
    for (const [label, value] of [
      ['Armor', colors.armor],
      ['Trim', colors.trim],
    ]) {
      const sample = header.getByRole('img', { name: label + ' ' + value });
      expect(sample.parentElement).toHaveTextContent(label);
      expect(sample).toHaveStyle({ backgroundColor: value });
      expect(sample).toHaveClass('size-5', 'ring-1');
    }
  }
});

it('keeps the compact editor named without repeating the heading and returns to team colors', () => {
  render(<ForcePaint compact />);
  expect(screen.getByText('Force Paint')).toHaveClass('sr-only');
  expect(select()).toHaveAccessibleDescription(
    /autosaves in this browser only.*rings show teams/i,
  );
  expect(screen.queryByRole('button')).toBeNull();
  choose(FACTION_PAINTS[0].code);
  const reset = screen.getByRole('button', { name: 'Use Team Colors' });
  expect(reset).toHaveTextContent(/^Use Team Colors$/);
  fireEvent.click(reset);
  expect(select()).toHaveDisplayValue('Team Colors');
  expect(select()).toHaveFocus();
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps the same compact picker and reset layout for presets and custom paint', () => {
  render(<ForcePaint compact />);
  for (const value of ['CSJ', 'custom']) {
    choose(value);
    const reset = screen.getByRole('button', { name: 'Use Team Colors' });
    const row = reset.parentElement!;
    expect(row.firstElementChild).toContainElement(select());
    expect(row.firstElementChild).toHaveClass('min-w-0', 'flex-[1_1_11rem]');
    expect(row).toHaveClass('flex-wrap');
    if (value === 'CSJ') {
      const sample = screen.getByRole('img', { name: /^Armor / });
      expect(select().compareDocumentPosition(sample)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
    expect(reset).toHaveClass('shrink-0');
    expect(select()).not.toHaveClass('scroll-mt-48');
  }
});

it('matches Workshop picker heights and keeps the paint field clear of the preview', () => {
  render(
    <>
      <ForcePaint />
      <AppearanceSelect designId="atlas-as7-d" />
    </>,
  );
  expect(select()).toHaveClass(
    CONTROL_HEIGHT,
    'scroll-mt-48',
    'sm:scroll-mt-0',
    'short-screen:scroll-mt-0',
  );
  const miniature = screen.getByRole('combobox', { name: 'Battle Miniature' });
  expect(miniature).toHaveClass(CONTROL_HEIGHT);
  // A matching minimum height alone leaves the browser's native field
  // padding, fill and border different from the neighbouring paint selector.
  const fieldStyle = (el: HTMLElement) =>
    [...el.classList]
      .filter((name) => /^(bg-|border-|px-|py-)/.test(name))
      .sort();
  expect(fieldStyle(miniature)).toEqual(fieldStyle(select()));
});

it('summarizes the view without repeating the finish and flags opposing colors', () => {
  const view = (side: GameSide) => (
    <WorkshopView
      posture={MechPosture.Standing}
      setPosture={jest.fn()}
      tabletop={false}
      setTabletop={jest.fn()}
      side={side}
      setSide={jest.fn()}
      silhouette={false}
      setSilhouette={jest.fn()}
      onReset={jest.fn()}
    />
  );
  const { rerender } = render(view(GameSide.Player));
  const title = screen.getByText('View').closest('summary')!;
  expect(title.closest('details')).toHaveProperty('open', false);
  expect(title).toHaveTextContent(/Standing · Studio$/);
  for (const preset of FACTION_PAINTS) {
    act(() => setMiniaturePaint({ kind: 'faction', code: preset.code }));
    expect(title).toHaveTextContent(/Standing · Studio$/);
  }
  rerender(view(GameSide.Opponent));
  act(() =>
    setMiniaturePaint({ kind: 'custom', armor: '#021234', trim: '#ffe060' }),
  );
  expect(title).toHaveTextContent('Standing · Studio · Opposing colors');
  expect(title).not.toHaveTextContent('Custom');
  rerender(view(GameSide.Player));
  expect(title).toHaveTextContent(/Standing · Studio$/);
});

it('keeps both custom pickers and visible hex values in sync even at color extremes', () => {
  render(<ForcePaint compact />);
  const preset = FACTION_PAINTS[0];
  choose(preset.code);
  choose('custom');
  const armor = screen.getByLabelText('Armor');
  const trim = screen.getByLabelText('Trim');
  const grid = screen.getByText('Armor').parentElement!.parentElement!;
  expect(grid).toContainElement(trim);
  expect(grid).toHaveClass(
    'grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))]',
  );
  expect(armor).toHaveValue(preset.armor);
  expect(trim).toHaveValue(preset.trim);
  fireEvent.change(armor, { target: { value: '#000000' } });
  fireEvent.change(trim, { target: { value: '#ffffff' } });

  for (const [label, value] of [
    ['Armor', '#000000'],
    ['Trim', '#ffffff'],
  ]) {
    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('type', 'color');
    expect(input).toHaveValue(value);
    expect(input).toHaveAccessibleDescription(value);
    const hex = screen.getByText(value);
    expect(hex).toHaveClass('text-sm');
    expect(hex.previousElementSibling).toHaveStyle({ backgroundColor: value });
    expect(hex.previousElementSibling).toHaveClass('size-5', 'ring-1');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Use Team Colors' }));
  expect(select()).toHaveFocus();
  expect(select()).toHaveValue('team');
});

it('summarizes the current finish and both pigments without opening the paint editor', () => {
  const { container } = render(<ForcePaintSummary />);
  const team = paintedPalette(GameSide.Player, false, TEAM_PAINT);
  const expectSummary = (name: string, armor: string, trim: string) => {
    expect(container).toHaveTextContent(name);
    expect(screen.queryByRole('combobox')).toBeNull();
    for (const [label, value] of [
      ['Armor', armor],
      ['Trim', trim],
    ]) {
      const sample = screen.getByRole('img', { name: label + ' ' + value });
      expect(sample).toHaveStyle({ backgroundColor: value });
      expect(sample).toHaveClass('size-4', 'ring-1');
    }
  };
  expectSummary('Team Colors', team.armor, team.trim);
  for (const preset of FACTION_PAINTS) {
    act(() => setMiniaturePaint({ kind: 'faction', code: preset.code }));
    expectSummary(preset.name, preset.armor, preset.trim);
  }
  act(() =>
    setMiniaturePaint({ kind: 'custom', armor: '#010203', trim: '#ccbbaa' }),
  );
  expectSummary('Custom', '#010203', '#ccbbaa');
  act(() => setMiniaturePaint(TEAM_PAINT));
  expectSummary('Team Colors', team.armor, team.trim);
});
