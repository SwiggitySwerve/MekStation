import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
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
  return (
    <GeneratedMapForm
      recipe={recipe}
      onChange={(next) => {
        onChange(next);
        setRecipe(next);
      }}
    >
      <p>the map</p>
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

it('draws another map for New Map', () => {
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'New Map' }));
  expect(last()).toEqual({ ...FIRST, seed: 500000 });
  expect(field('Map Number')).toHaveValue('500000');
  jest.restoreAllMocks();
});

it('shows a water that is the only one as text', () => {
  render(<Form />);
  expect(screen.queryByRole('combobox', { name: 'Water' })).toBeNull();
  expect(screen.getByTestId('generated-water')).toHaveTextContent('River');
});

it('offers plain and hills, each dry, with a river and with a lake', () => {
  render(<Form />);
  const offered = (name: string) =>
    Array.from(field(name).querySelectorAll('option'), (o) => o.textContent);
  expect(offered('Landform')).toEqual(['Plain', 'Hills', 'Valley']);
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
    'This is not a map code.',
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

it('copies the code of the map', async () => {
  const writeText = jest.fn(async () => {});
  Object.assign(navigator, { clipboard: { writeText } });
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Map Code' }));
  expect(writeText).toHaveBeenCalledWith(recipeText(FIRST));
  expect(await screen.findByText('Map code copied.')).toBeInTheDocument();
});

it('shows the code to copy by hand where copying is refused', async () => {
  Object.assign(navigator, {
    clipboard: { writeText: async () => Promise.reject(new Error('no')) },
  });
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Map Code' }));
  expect(
    await screen.findByDisplayValue(recipeText(FIRST)),
  ).toBeInTheDocument();
});
