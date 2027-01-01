import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IPictureHex } from '@/components/gameplay/battlefieldPicture.model';
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { frameOf } from '@/components/gameplay/battlefieldPicture.geometry';
import { type Landform } from '@/types/battlefield/SiteProfile';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  GENERATOR_VERSION,
  battlefieldOf,
} from '@/utils/gameplay/battlefield/generate';
import { sizeRefusal } from '@/utils/gameplay/battlefield/pairs';
import { readRecipe, recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { GeneratedMapForm } from '../GeneratedMapForm';
import { mapPictureOf } from '../mapPictureOf';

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

const LONG = { ...FIRST, radius: 19, halfWidth: 11 } as const;
const optionsOf = (name: string) =>
  Array.from(field(name).querySelectorAll('option'), (option) => [
    option.textContent,
    option.disabled,
  ]);

it('makes the map long and a hexagon again, both numbers at once', () => {
  render(<Form />);
  choose('Size', '12');
  const medium = last();
  expect(screen.getByText('The forces start 10 hexes apart.')).toBeVisible();

  choose('Map Shape', 'long');
  expect(last()).toEqual({ ...LONG });
  expect(screen.getByText('The forces start 34 hexes apart.')).toBeVisible();
  // There is one long size, so there is nothing to choose.
  expect(screen.queryByLabelText('Size')).toBeNull();
  expect(screen.getByText('39 by 23 Hexes')).toBeVisible();

  choose('Map Shape', 'hexagon');
  expect(last()).toEqual(medium);
  expect(recipeText(last())).toBe(recipeText(medium));
  expect(field('Size')).toHaveValue('12');
});

it('offers each shape where the landform can have it, and says why not', () => {
  render(<Form />);
  const all = [
    ['Hexagon', false],
    ['Long', false],
    ['Wide', false],
  ];
  for (const landform of ['plain', 'hills', 'valley']) {
    choose('Landform', landform);
    expect(optionsOf('Map Shape')).toEqual(all);
  }
  choose('Landform', 'canyon');
  expect(optionsOf('Map Shape')).toEqual([
    ['Hexagon', false],
    ['Long', true],
    ['Wide', true],
  ]);
  expect(field('Map Shape')).toHaveAccessibleDescription(
    'A long or wide map cannot be a canyon yet.',
  );
  choose('Landform', 'mountain_side');
  expect(optionsOf('Map Shape')).toEqual([
    ['Hexagon', true],
    ['Long', false],
    ['Wide', false],
  ]);
  expect(field('Map Shape')).toHaveAccessibleDescription(
    'A mountain side needs a long or wide map.',
  );
});

it('lets every landform follow every other, in a shape it can have', () => {
  render(<Form />);
  choose('Size', '12');
  const landforms = Object.keys(TRIAL_SITES) as Landform[];
  for (const shape of ['hexagon', 'long', 'wide'])
    for (const before of landforms)
      for (const after of landforms) {
        choose('Landform', before);
        const offered = optionsOf('Map Shape').find(
          ([name]) => name === titleWords(shape),
        )!;
        if (!offered[1]) choose('Map Shape', shape);
        choose('Landform', after);
        const { site } = last();
        expect(site.landform).toBe(after);
        expect(sizeRefusal(sizeOf(last()), site)).toBeUndefined();
        expect(readRecipe(recipeText(last()))).toEqual({ recipe: last() });
      }
  // A hexagon gives way to a long map, and is there again after it.
  choose('Landform', 'crater_field');
  choose('Landform', 'mountain_side');
  expect(last()).toMatchObject(RECTANGLE_SIZES.long);
  choose('Landform', 'crater_field');
  expect(last()).toMatchObject({ radius: 12 });
  expect(last().halfWidth).toBeUndefined();
});

it('makes the map wide and names its size', () => {
  render(<Form />);
  choose('Map Shape', 'wide');
  expect(last()).toEqual({ ...FIRST, radius: 10, halfWidth: 20 });
  expect(screen.getByText('The forces start 16 hexes apart.')).toBeVisible();
  expect(screen.getByText('41 by 21 Hexes')).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Valley, River, Wide' }),
  ).toBeInTheDocument();
});

describe('the flank of a mountain side', () => {
  const MOUNTAIN = {
    ...FIRST,
    site: trialSite('mountain_side', 'none', usual),
  };
  const shaped = (shape: 'long' | 'wide') => ({
    ...MOUNTAIN,
    ...RECTANGLE_SIZES[shape],
  });

  it('is asked for a mountain side only, in place of the hills', () => {
    render(<Form />);
    expect(screen.queryByLabelText('Mountain On')).toBeNull();
    choose('Landform', 'mountain_side');
    expect(field('Mountain On')).toHaveDisplayValue('Either');
    expect(screen.queryByLabelText('Hills')).toBeNull();
    expect(last().site).not.toHaveProperty('mountainOn');
    choose('Mountain On', 'left');
    expect(last().site.mountainOn).toBe('left');
    // Another shape, other woods and another number keep it.
    choose('Map Shape', 'wide');
    choose('Woods', 'more');
    expect(last().site.mountainOn).toBe('left');
    expect(
      screen.getByRole('button', {
        name: 'Mountain Side, None, Wide, Mountain Left, More Woods',
      }),
    ).toBeInTheDocument();
    choose('Mountain On', 'either');
    expect(last().site).not.toHaveProperty('mountainOn');
    choose('Mountain On', 'right');
    choose('Landform', 'valley');
    expect(last().site).not.toHaveProperty('mountainOn');
  });

  it.each(['long', 'wide'] as const)(
    'is where its words say in the picture of a %s map',
    (shape) => {
      render(<Form first={shaped(shape)} />);
      const options = [
        ...field('Mountain On').querySelectorAll('option'),
      ].filter(({ value }) => value !== 'either');
      expect(options).toHaveLength(2);
      for (const { value, textContent: words } of options) {
        choose('Mountain On', value);
        for (let seed = 1; seed <= 5; seed++) {
          const made = battlefieldOf({ ...last(), seed }, undefined);
          if (!made.ok) throw new Error('no map');
          const picture = mapPictureOf(made.battlefield);
          const { placed } = frameOf(picture.hexes, picture.turn);
          const middle = (of: (hex: IPictureHex) => boolean) => {
            const some = placed.filter(({ hex }) => of(hex));
            const mean = (axis: 'x' | 'y') =>
              some.reduce((sum, hex) => sum + hex[axis], 0) / some.length;
            return { x: mean('x'), y: mean('y') };
          };
          const all = middle(() => true);
          const wall = middle(({ level }) => level >= 6);
          const mine = middle(
            ({ r }) => r === startRowOf('player', sizeOf(last())),
          );
          const [x, y] = [wall.x - all.x, wall.y - all.y];
          // Farther toward the side the words name than along it.
          const far = Math.min(...[x, y].map(Math.abs));
          const named = words!.match(/Above|Below/)?.[0] ?? words!;
          const toward = { Above: -y, Below: y, Left: -x, Right: x }[named]!;
          expect(toward).toBeGreaterThan(far);
          // And on that hand of the player, who looks at the enemy.
          const ahead = { x: all.x - mine.x, y: all.y - mine.y };
          const right = ahead.x * y - ahead.y * x;
          expect(Math.sign(right)).toBe(words!.startsWith('Right') ? 1 : -1);
        }
      }
    },
  );
});

it('names a long map in the folded line', () => {
  render(<Form first={LONG} />);
  expect(
    screen.getByRole('button', { name: 'Valley, River, Long' }),
  ).toBeInTheDocument();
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
    'Mountain Side',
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
