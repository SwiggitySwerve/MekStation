import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';

import { GeneratedMapForm } from '../GeneratedMapForm';

const usual = { woods: 'usual', hills: 'usual' } as const;
const FIRST: IBattlefieldRecipe = {
  site: trialSite('valley', 'river', usual),
  seed: 1,
  radius: 8,
  generatorVersion: GENERATOR_VERSION,
};

const onChange = jest.fn();
function Form({ first = FIRST }: { readonly first?: IBattlefieldRecipe }) {
  const [recipe, setRecipe] = useState(first);
  const [open, setOpen] = useState(false);
  return (
    <GeneratedMapForm
      recipe={recipe}
      onChange={(next) => {
        onChange(next);
        setRecipe(next);
      }}
      open={open}
      onOpen={setOpen}
    >
      <p>more settings</p>
    </GeneratedMapForm>
  );
}
const field = (name: string) => screen.getByLabelText(name);
const choose = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const last = (): IBattlefieldRecipe => onChange.mock.calls.at(-1)![0];

beforeEach(() => onChange.mockReset());

it('offers the landforms, sizes and levels, starting from the recipe', () => {
  render(<Form />);
  expect(field('Landform')).toHaveValue('valley');
  expect(
    Array.from(field('Size').querySelectorAll('option'), (o) => o.textContent),
  ).toEqual([
    'Small, Radius 8',
    'Medium, Radius 12',
    'Large, Radius 17',
    'Tiny, Radius 5',
  ]);
  expect(field('Woods')).toHaveDisplayValue('Usual');
  expect(field('Hills')).toHaveDisplayValue('Usual');
  expect(field('Map Number')).toHaveValue('1');
});

it('changes the size and keeps the landform and the number', () => {
  render(<Form />);
  choose('Map Number', '77');
  choose('Size', '12');
  expect(last()).toEqual({ ...FIRST, seed: 77, radius: 12 });
});

it('builds the site of the woods and hills chosen', () => {
  render(<Form />);
  choose('Woods', 'more');
  choose('Hills', 'less');
  expect(last().site).toEqual(
    trialSite('valley', 'river', { woods: 'more', hills: 'less' }),
  );
  expect(field('Woods')).toHaveDisplayValue('More');
  expect(field('Hills')).toHaveDisplayValue('Less');
});

it('takes whole numbers up to 4294967295 as the map number', () => {
  render(<Form />);
  choose('Map Number', '4294967295');
  expect(last().seed).toBe(4294967295);
  onChange.mockReset();
  choose('Map Number', '4294967296');
  choose('Map Number', '12a');
  expect(field('Map Number')).toHaveValue('12');
  expect(last().seed).toBe(12);
  onChange.mockReset();
  choose('Map Number', '');
  expect(field('Map Number')).toHaveValue('');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(field('Map Number'));
  expect(field('Map Number')).toHaveValue('12');
});

it('says what the map number gives', () => {
  render(<Form />);
  expect(field('Map Number')).toHaveAccessibleDescription(
    'The same number and settings give the same map.',
  );
});

it('folds the settings on a narrow screen to one line', () => {
  render(<Form />);
  const line = screen.getByRole('button', {
    name: 'Valley, River, Small',
  });
  const fields = () => screen.getByTestId('map-settings');
  expect(line).toHaveClass('@2xl:hidden');
  expect(line).toHaveAttribute('aria-expanded', 'false');
  expect(fields()).toHaveClass('hidden', '@2xl:grid');
  fireEvent.click(line);
  expect(line).toHaveAttribute('aria-expanded', 'true');
  expect(fields()).not.toHaveClass('hidden');
  choose('Woods', 'more');
  expect(line).toHaveTextContent(/^Valley, River, Small, More Woods$/);
  choose('Hills', 'more');
  expect(line).toHaveTextContent(
    /^Valley, River, Small, More Woods, More Hills$/,
  );
  choose('Woods', 'less');
  choose('Hills', 'usual');
  expect(line).toHaveTextContent(/^Valley, River, Small, Less Woods$/);
});

it('shows a water that is the only one as text', () => {
  render(<Form />);
  expect(screen.queryByRole('combobox', { name: 'Water' })).toBeNull();
  const water = screen.getByTestId('generated-water');
  expect(water).toHaveTextContent('River');
  // The one size of the selects and the number field.
  expect(water.querySelector('dd')).toHaveClass('text-sm');
});

it('offers plain and hills, each dry, with a river and with a lake', () => {
  render(<Form />);
  const offered = (name: string) =>
    Array.from(field(name).querySelectorAll('option'), (o) => o.textContent);
  expect(offered('Landform')).toEqual([
    'Plain',
    'Hills',
    'Valley',
    'Mountains',
    'Canyon',
    'Crater Field',
  ]);
  for (const landform of ['plain', 'hills']) {
    choose('Landform', landform);
    expect(offered('Water')).toEqual(['None', 'River', 'Lake']);
  }
});

it('keeps the water where it is offered, else takes the usual one', () => {
  render(<Form />);
  choose('Landform', 'hills');
  expect(field('Water')).toHaveValue('river');
  choose('Water', 'lake');
  choose('Landform', 'plain');
  expect(last().site).toEqual(trialSite('plain', 'lake', usual));
  // A valley is offered with a river only.
  choose('Landform', 'valley');
  expect(last().site.water).toBe('river');
});

describe('where nothing grows', () => {
  const plain = TRIAL_SITES.plain;
  beforeEach(() => {
    const bare = { ...FIRST.site, landform: 'plain', water: 'river' } as const;
    TRIAL_SITES.plain = {
      river: { ...bare, vegetation: 0, plants: 'none' },
    };
  });
  afterEach(() => {
    TRIAL_SITES.plain = plain;
  });

  it('disables Woods, with its reason', () => {
    render(<Form />);
    expect(field('Woods')).toBeEnabled();
    choose('Landform', 'plain');
    expect(field('Woods')).toBeDisabled();
    expect(field('Woods')).toHaveAccessibleDescription('Nothing grows here.');
  });
});

const openCodeDialog = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Use Map Code' }));
};
const useCode = (code: string) => {
  choose('Map Code', code);
  fireEvent.click(screen.getByRole('button', { name: 'Use Code' }));
};

it('keeps the present map and says why for a code that is wrong', () => {
  render(<Form />);
  openCodeDialog();
  useCode('mekmap1-nonsense');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This is not a complete map code. Paste all of it, from mekmap1- on.',
  );
  expect(onChange).not.toHaveBeenCalled();
  expect(field('Map Number')).toHaveValue('1');
});

it('takes the map of a good code', () => {
  const other: IBattlefieldRecipe = {
    site: trialSite('valley', 'river', { woods: 'less', hills: 'more' }),
    seed: 4000000000,
    radius: 17,
    generatorVersion: GENERATOR_VERSION,
  };
  render(<Form />);
  openCodeDialog();
  useCode(`  ${recipeText(other)} `);
  expect(last()).toEqual(other);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(field('Map Number')).toHaveValue('4000000000');
  expect(field('Size')).toHaveValue('17');
  expect(field('Woods')).toHaveDisplayValue('Less');
  expect(field('Hills')).toHaveDisplayValue('More');
});

it('names a site of a code that no choice makes, and keeps it', () => {
  const own = { ...FIRST, site: { ...FIRST.site, relief: 0.9 } };
  render(<Form first={own} />);
  expect(field('Hills')).toHaveDisplayValue('From Code');
  choose('Size', '12');
  expect(last().site.relief).toBe(0.9);
});

const copyCode = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Copy Map Code' }));

it('copies the code of the map with the button beside its number', async () => {
  const writeText = jest.fn(async () => {});
  Object.assign(navigator, { clipboard: { writeText } });
  render(<Form />);
  copyCode();
  expect(writeText).toHaveBeenCalledWith(recipeText(FIRST));
  expect(await screen.findByText('Copied')).toBeInTheDocument();
  choose('Size', '12');
  expect(screen.queryByText('Copied')).toBeNull();
});

it('shows a tick in place of the copy icon for a moment', async () => {
  jest.useFakeTimers();
  Object.assign(navigator, { clipboard: { writeText: async () => {} } });
  render(<Form />);
  const icon = () =>
    screen
      .getByRole('button', { name: 'Copy Map Code' })
      .querySelector('[data-icon-name]')!
      .getAttribute('data-icon-name');
  expect(icon()).toBe('copy');
  await act(async () => copyCode());
  expect(icon()).toBe('check');
  // The word is for screen readers only, so nothing sticks out of the row.
  expect(screen.getByRole('status')).toHaveClass('sr-only');
  expect(screen.getByRole('status')).toHaveTextContent('Copied');
  await act(() => jest.advanceTimersByTimeAsync(2000));
  expect(icon()).toBe('copy');
  expect(screen.getByRole('status')).toHaveTextContent('');
  jest.useRealTimers();
});

it('keeps only Use Map Code in the menu', () => {
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  expect(
    screen.getAllByRole('menuitem').map((item) => item.textContent),
  ).toEqual(['Use Map Code']);
});

it('shows the code to copy by hand where copying is refused', async () => {
  Object.assign(navigator, {
    clipboard: { writeText: async () => Promise.reject(new Error('no')) },
  });
  render(<Form />);
  copyCode();
  expect(
    await screen.findByDisplayValue(recipeText(FIRST)),
  ).toBeInTheDocument();
});

it('keeps the hills when the woods change, and both with the landform', () => {
  render(<Form />);
  choose('Hills', 'less');
  choose('Woods', 'more');
  expect(last().site).toEqual(
    trialSite('valley', 'river', { woods: 'more', hills: 'less' }),
  );
  TRIAL_SITES.hills = {
    river: { ...FIRST.site, landform: 'hills', relief: 0.5 },
  };
  choose('Size', '12');
  choose('Landform', 'hills');
  expect(last().site).toEqual(
    trialSite('hills', 'river', { woods: 'more', hills: 'less' }),
  );
  delete TRIAL_SITES.hills;
});

it('shows the number of a code, not the one still being typed', () => {
  render(<Form />);
  choose('Map Number', '555');
  openCodeDialog();
  useCode(recipeText({ ...FIRST, seed: 9 }));
  expect(field('Map Number')).toHaveValue('9');
});

it('shows a number set from outside over a typed one', () => {
  const view = render(
    <GeneratedMapForm
      recipe={FIRST}
      onChange={onChange}
      open
      onOpen={jest.fn()}
    />,
  );
  choose('Map Number', '');
  view.rerender(
    <GeneratedMapForm
      recipe={{ ...FIRST, seed: 42 }}
      onChange={onChange}
      open
      onOpen={jest.fn()}
    />,
  );
  expect(field('Map Number')).toHaveValue('42');
});

it('drops the code error once another code is typed', () => {
  render(<Form />);
  openCodeDialog();
  useCode('mekmap1-nonsense');
  expect(screen.getByRole('alert')).toBeInTheDocument();
  choose('Map Code', 'mekmap1-');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('offers no tiny mountains and says why', () => {
  render(<Form first={{ ...FIRST, radius: 5 }} />);
  choose('Landform', 'mountains');
  // A size mountains cannot have gives way to the smallest they can.
  expect(last()).toMatchObject({ radius: 8 });
  expect(last().site.landform).toBe('mountains');
  expect(screen.getByRole('option', { name: 'Tiny, Radius 5' })).toBeDisabled();
  expect(
    screen.getByText('Mountains need a map of radius 8 or more.'),
  ).toBeInTheDocument();
  choose('Landform', 'valley');
  expect(screen.getByRole('option', { name: 'Tiny, Radius 5' })).toBeEnabled();
  expect(
    screen.queryByText('Mountains need a map of radius 8 or more.'),
  ).not.toBeInTheDocument();
});

it('names the dry bed of a canyon a dry river bed, everywhere it shows', () => {
  render(<Form />);
  choose('Landform', 'canyon');
  expect(last().site).toEqual(trialSite('canyon', 'river', usual));
  choose('Water', 'dry_bed');
  expect(
    Array.from(field('Water').querySelectorAll('option'), (o) => o.textContent),
  ).toEqual(['Dry River Bed', 'River']);
  expect(
    screen.getByRole('button', { name: 'Canyon, Dry River Bed, Small' }),
  ).toBeInTheDocument();
});

describe('Works', () => {
  const NOTE = "Earth banks that cover 'Mechs, with bunkers for troops.";

  it('lays ramparts for the player, and takes them away again', () => {
    render(<Form />);
    const works = field('Works');
    expect(works).toHaveDisplayValue('None');
    expect(
      Array.from(works.querySelectorAll('option'), (o) => o.textContent),
    ).toEqual(['None', 'Ramparts']);
    expect(works).not.toHaveAccessibleDescription();

    choose('Works', 'ramparts');
    expect(last()).toEqual({
      ...FIRST,
      works: { kind: 'ramparts', holder: 'south' },
    });
    expect(field('Works')).toHaveAccessibleDescription(NOTE);

    choose('Works', 'none');
    expect(last()).toStrictEqual(FIRST);
  });

  it('offers none where they find no room, and says why', () => {
    const reason = 'Ramparts in a valley need a map of radius 8 or more.';
    render(<Form />);
    choose('Works', 'ramparts');
    choose('Size', '5');
    expect(last()).toStrictEqual({ ...FIRST, radius: 5 });
    expect(field('Works')).toBeDisabled();
    expect(field('Works')).toHaveDisplayValue('None');
    expect(field('Works')).toHaveAccessibleDescription(reason);
    choose('Landform', 'plain');
    expect(field('Works')).toBeEnabled();
    choose('Works', 'ramparts');
    choose('Landform', 'canyon');
    expect(last()).not.toHaveProperty('works');
    expect(field('Works')).toHaveAccessibleDescription(
      'Ramparts cannot be laid in a canyon yet.',
    );
  });

  it('keeps the choice when another setting changes, and names it', () => {
    render(<Form />);
    choose('Works', 'ramparts');
    choose('Landform', 'plain');
    choose('Woods', 'more');
    choose('Size', '12');
    choose('Map Number', '9');
    expect(last().works).toEqual({ kind: 'ramparts', holder: 'south' });
    expect(
      screen.getByRole('button', {
        name: 'Plain, River, Medium, More Woods, Ramparts',
      }),
    ).toBeInTheDocument();
  });
});
