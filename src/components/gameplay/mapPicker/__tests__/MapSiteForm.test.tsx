import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type {
  IMapChoice,
  IMapPlace,
  ISiteLevels,
} from '@/types/battlefield/MapChoice';
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { siteOptions, siteProfile } from '@/utils/gameplay/battlefield/climate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  changeSite,
  firstRecipe,
  readSite,
} from '@/utils/gameplay/battlefield/siteChoice';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import type { IPlanets } from '../usePlanets';

import { type MapLocks, MapSiteForm } from '../MapSiteForm';

jest.mock('@/utils/gameplay/battlefield/climate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/climate')
  >('@/utils/gameplay/battlefield/climate');
  return { ...actual, siteOptions: jest.fn(actual.siteOptions) };
});

const FIRST: IBattlefieldRecipe = firstRecipe({
  climate: 'temperate',
  landform: 'valley',
  water: 'river',
});
/** The first map with other choices, woods and hills. */
const made = (
  choices: SiteChoices,
  levels: Partial<ISiteLevels> = {},
): IBattlefieldRecipe =>
  changeSite({ recipe: FIRST }, undefined, { choices, levels }).recipe;
/** A site of before the climates, which no choice makes. */
const OLD: IBattlefieldRecipe = {
  ...FIRST,
  site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
};

const onChange = jest.fn();
function Form({
  first = FIRST,
  place,
  facts,
  planets,
  locked,
  offersWorks,
  shapes,
}: {
  readonly first?: IBattlefieldRecipe;
  readonly place?: IMapPlace;
  readonly facts?: IClimateFacts;
  readonly planets?: IPlanets;
  readonly locked?: MapLocks;
  readonly offersWorks?: boolean;
  readonly shapes?: boolean;
}) {
  const [value, setValue] = useState<IMapChoice>({ recipe: first, place });
  const [open, setOpen] = useState(false);
  return (
    <MapSiteForm
      value={value}
      onChange={(next) => {
        onChange(next.recipe, next);
        setValue(next);
      }}
      facts={facts}
      planets={planets}
      locked={locked}
      offersWorks={offersWorks}
      shapes={shapes}
      open={open}
      onOpen={setOpen}
    >
      <p>more settings</p>
    </MapSiteForm>
  );
}
const field = (name: string) => screen.getByLabelText(name);
const choose = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const last = (): IBattlefieldRecipe => onChange.mock.calls.at(-1)![0];
/** One of the lists with reasons. */
const list = (name: string) => screen.getByRole('combobox', { name });
const entries = (name: string): HTMLElement[] => {
  if (list(name).getAttribute('aria-expanded') === 'false')
    fireEvent.click(list(name));
  return within(screen.getByRole('listbox', { name })).getAllByRole('option');
};
const entry = (name: string, label: string) =>
  entries(name).find((option) => option.textContent!.startsWith(label))!;
const pick = (name: string, label: string) =>
  fireEvent.click(entry(name, label));

beforeEach(() => {
  onChange.mockReset();
  localStorage.clear();
});

it('offers the landforms, sizes and levels, starting from the recipe', () => {
  render(<Form />);
  expect(list('Landform')).toHaveTextContent('Valley');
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
  expect(last()).toMatchObject({ seed: 77, radius: 12 });
  expect(readSite({ recipe: last() })).toEqual(readSite({ recipe: FIRST }));
});

const LONG = { ...FIRST, radius: 19, halfWidth: 11 } as const;
const line = (name: string) => screen.getByRole('button', { name });
const useMapCode = (code: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Use Map Code' }));
  choose('Map Code', code);
  fireEvent.click(screen.getByRole('button', { name: 'Use Code' }));
};

it('makes the map long and a hexagon again, both numbers at once', () => {
  render(<Form shapes />);
  choose('Size', '12');
  const medium = last();
  expect(screen.getByText('The forces start 10 hexes apart.')).toBeVisible();

  choose('Map Shape', 'long');
  expect(last()).toEqual(LONG);
  expect(screen.getByText('The forces start 34 hexes apart.')).toBeVisible();
  expect(field('Size')).toHaveDisplayValue('39 × 23');
  expect(line('Valley, River, Long')).toBeInTheDocument();
  // Another number, woods and water keep the shape.
  choose('Map Number', '7');
  choose('Woods', 'more');
  pick('Water', 'Dry River Bed');
  expect(last()).toMatchObject({ seed: 7, radius: 19, halfWidth: 11 });
  choose('Map Number', '1');
  choose('Woods', 'usual');
  pick('Water', 'River');

  choose('Map Shape', 'hexagon');
  expect(recipeText(last())).toBe(recipeText(medium));
  expect(field('Size')).toHaveValue('12');
});

it.each(['long', 'wide'])(
  'offers a %s map only the landforms it can have, and says why',
  (shape) => {
    render(<Form shapes />);
    choose('Map Shape', shape);
    const reasons = entries('Landform').flatMap((option) =>
      option.getAttribute('aria-disabled') === 'true'
        ? [option.textContent]
        : [],
    );
    expect(reasons.length).toBeGreaterThan(2);
    for (const reason of reasons)
      expect(reason).toMatch(
        /A long or wide map cannot be .* yet\.|cannot have a river/,
      );
    for (const name of ['Plain', 'Hills', 'Valley', 'Mountain Side'])
      expect(entry('Landform', name)).not.toHaveAttribute(
        'aria-disabled',
        'true',
      );
  },
);

it('makes the map wide and names its size, the longer side first', () => {
  render(<Form shapes />);
  choose('Map Shape', 'wide');
  expect(last()).toMatchObject({ radius: 10, halfWidth: 20 });
  expect(screen.getByText('The forces start 16 hexes apart.')).toBeVisible();
  expect(field('Size')).toHaveDisplayValue('41 × 21');
  expect(line('Valley, River, Wide')).toBeInTheDocument();
});

const sizesOffered = () =>
  Array.from(field('Size').querySelectorAll('option'), (o) => o.textContent);

it('offers two sizes of a long and of a wide map, and keeps the one chosen', () => {
  render(<Form shapes />);
  choose('Map Shape', 'long');
  expect(sizesOffered()).toEqual(['39 × 23', '47 × 33']);
  // Read out, the short text keeps its words.
  expect(
    screen.getByRole('option', { name: '47 by 33 Hexes' }),
  ).toHaveTextContent('47 × 33');
  choose('Size', '23');
  const GREAT_LONG = { radius: 23, halfWidth: 16 };
  expect(last()).toMatchObject({ seed: 1, ...GREAT_LONG });
  expect(screen.getByText('The forces start 42 hexes apart.')).toBeVisible();
  // No new word for the shape: the size says it.
  expect(field('Map Shape')).toHaveValue('long');
  expect(line('Valley, River, Long, 47 by 33 Hexes')).toBeInTheDocument();
  // Another number, woods and landform keep the size.
  choose('Map Number', '7');
  choose('Woods', 'more');
  pick('Landform', 'Mountain Side');
  expect(last()).toMatchObject({ seed: 7, ...GREAT_LONG });
  // The other shape is as large, and back again.
  choose('Map Shape', 'wide');
  expect(last()).toMatchObject({ seed: 7, radius: 12, halfWidth: 30 });
  expect(sizesOffered()).toEqual(['41 × 21', '61 × 25']);
  expect(screen.getByText('The forces start 20 hexes apart.')).toBeVisible();
  choose('Map Shape', 'long');
  expect(last()).toMatchObject(GREAT_LONG);
  // A hexagon has no great size, so the step is not kept over one.
  choose('Map Shape', 'hexagon');
  choose('Map Shape', 'wide');
  expect(last()).toMatchObject({ radius: 10, halfWidth: 20 });
});

it('takes the code of a great map', () => {
  render(<Form shapes />);
  const great = { ...FIRST, radius: 12, halfWidth: 30 } as const;
  useMapCode(recipeText(great));
  expect(last()).toEqual(great);
  expect(field('Size')).toHaveDisplayValue('61 × 25');
});

it('gives up the landform for a long map and says so', () => {
  render(<Form shapes first={made({ landform: 'mountains' })} />);
  choose('Map Shape', 'long');
  expect(last().site.landform).not.toBe('mountains');
  expect(
    screen.getByText(
      'Mountains dropped: a long or wide map cannot be mountains yet.',
    ),
  ).toBeVisible();
});

it('goes back to the hexagon before, one that came by a code too', () => {
  render(<Form shapes />);
  useMapCode(recipeText({ ...FIRST, radius: 17 }));
  expect(field('Size')).toHaveValue('17');
  useMapCode(recipeText(LONG));
  expect(field('Map Shape')).toHaveValue('long');
  choose('Map Shape', 'hexagon');
  expect(field('Size')).toHaveValue('17');
});

it('keeps the size of the last hexagon for a reload', () => {
  const { unmount } = render(<Form shapes />);
  choose('Size', '17');
  choose('Map Shape', 'wide');
  const wide = last();
  unmount();
  // After a reload only what the browser keeps is left.
  const kept = { ...localStorage };
  const reloaded = (size: string) => {
    const form = render(<Form shapes first={wide} />);
    choose('Map Shape', 'hexagon');
    expect(field('Size')).toHaveValue(size);
    form.unmount();
  };
  localStorage.clear();
  reloaded('8');
  Object.assign(localStorage, kept);
  reloaded('17');
});

describe('a mountain side', () => {
  const REASON = 'A mountain side needs a long or wide map.';
  const chosen = (shape: 'long' | 'wide') => {
    render(<Form shapes />);
    choose('Map Shape', shape);
    pick('Landform', 'Mountain Side');
  };

  it('has its reason on a hexagon, and is no entry without the shapes', () => {
    const { unmount } = render(<Form shapes />);
    expect(entry('Landform', 'Mountain Side')).toHaveTextContent(REASON);
    expect(entry('Landform', 'Mountain Side')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    pick('Landform', 'Mountain Side');
    expect(onChange).not.toHaveBeenCalled();
    unmount();
    render(<Form />);
    expect(entry('Landform', 'Mountain Side')).toBeUndefined();
    expect(entry('Landform', 'Mountains')).toBeDefined();
  });

  it('gives way to a hexagon, and a line says so', () => {
    chosen('wide');
    expect(last().site.landform).toBe('mountain_side');
    choose('Map Shape', 'hexagon');
    expect(last().site.landform).not.toBe('mountain_side');
    expect(
      screen.getByText(
        'Mountain Side dropped: a mountain side needs a long or wide map.',
      ),
    ).toBeVisible();
  });

  it('asks for its flank in place of the hills', () => {
    render(<Form shapes first={LONG} />);
    expect(screen.queryByLabelText('Mountain On')).toBeNull();
    pick('Landform', 'Mountain Side');
    expect(screen.queryByLabelText('Hills')).toBeNull();
    expect(field('Mountain On')).toHaveDisplayValue('Either');
    expect(last().site).not.toHaveProperty('mountainOn');
    choose('Mountain On', 'left');
    expect(last().site.mountainOn).toBe('left');
    choose('Mountain On', '');
    expect(last().site).not.toHaveProperty('mountainOn');
  });

  it('keeps the flank through a number, a shape and another landform', () => {
    chosen('long');
    choose('Mountain On', 'right');
    choose('Map Number', '12');
    choose('Woods', 'more');
    choose('Map Shape', 'wide');
    expect(last().site.mountainOn).toBe('right');
    pick('Landform', 'Hills');
    expect(last().site).not.toHaveProperty('mountainOn');
    pick('Landform', 'Mountain Side');
    expect(last().site.mountainOn).toBe('right');
  });

  it.each([
    ['long', 'Mountain Left (Above)'],
    ['wide', 'Mountain Left'],
  ] as const)('on a %s map reads "%s" in the folded line', (shape, words) => {
    chosen(shape);
    pick('Water', 'None');
    choose('Mountain On', 'left');
    const folded = screen.getByRole('button', {
      name: `Mountain Side, No Water, ${shape === 'long' ? 'Long' : 'Wide'}, ${words}`,
    });
    expect(folded).toBeInTheDocument();
    // The word of the list, in both places.
    expect(field('Mountain On')).toHaveDisplayValue(
      words.replace('Mountain ', ''),
    );
  });
});

describe('a canyon', () => {
  it('asks how it runs and for its floor on a rectangle only', () => {
    render(<Form shapes first={made({ landform: 'canyon' })} />);
    expect(screen.queryByLabelText('Canyon Runs')).toBeNull();
    expect(screen.queryByLabelText('Floor')).toBeNull();
    choose('Map Shape', 'long');
    expect(last().site.landform).toBe('canyon');
    expect(field('Canyon Runs')).toHaveDisplayValue('Along');
    expect(
      screen.getByText('The canyon runs from one force to the other.'),
    ).toBeInTheDocument();
    expect(field('Floor')).toHaveDisplayValue('Narrow');
    expect(field('Hills')).toBeEnabled();
    choose('Map Shape', 'wide');
    expect(field('Canyon Runs')).toHaveDisplayValue('Across');
    expect(
      screen.getByText('The canyon lies between the two forces.'),
    ).toBeInTheDocument();
    pick('Landform', 'Hills');
    expect(screen.queryByLabelText('Canyon Runs')).toBeNull();
  });

  it('hands on what was chosen, and the folded line names it', () => {
    render(<Form shapes first={made({ landform: 'canyon' })} />);
    choose('Map Shape', 'long');
    pick('Water', 'River');
    choose('Canyon Runs', 'across');
    choose('Floor', 'wide');
    expect(last().site).toMatchObject({
      canyonRuns: 'across',
      canyonFloor: 'wide',
    });
    expect(
      screen.getByRole('button', {
        name: /Canyon, River, Long, Across, Wide Floor$/,
      }),
    ).toBeInTheDocument();
    choose('Floor', 'narrow');
    choose('Canyon Runs', 'along');
    expect(last().site).not.toHaveProperty('canyonRuns');
    expect(last().site).not.toHaveProperty('canyonFloor');
    // Back at the usual way of this shape, so the next one has its own.
    choose('Map Shape', 'wide');
    expect(field('Canyon Runs')).toHaveDisplayValue('Across');
  });
});

describe('a mountain climb', () => {
  const KEYS = ['high', 'climbHeight', 'climbRoad'];

  it('asks for the side, the height and the road in place of the hills', () => {
    render(<Form shapes first={LONG} />);
    expect(screen.queryByLabelText('Your Side')).toBeNull();
    pick('Landform', 'Mountain Climb');
    expect(screen.queryByLabelText('Hills')).toBeNull();
    expect(field('Your Side')).toHaveDisplayValue('Foot');
    expect(field('Height')).toHaveDisplayValue('High');
    expect(field('Road')).toHaveDisplayValue('On');
    for (const key of KEYS) expect(last().site).not.toHaveProperty(key);
    pick('Landform', 'Hills');
    for (const label of ['Your Side', 'Height', 'Road'])
      expect(screen.queryByLabelText(label)).toBeNull();
  });

  it('hands on what was chosen and what is usual again, and names it', () => {
    render(<Form shapes first={LONG} />);
    pick('Landform', 'Mountain Climb');
    choose('Your Side', 'top');
    choose('Height', 'low');
    choose('Road', 'off');
    // The player starts in the south.
    expect(last().site).toMatchObject({
      high: 'south',
      climbHeight: 'low',
      climbRoad: 'off',
    });
    expect(
      screen.getByRole('button', {
        name: /^Mountain Climb, .*Long, Your Side Top, Low Height, No Road$/,
      }),
    ).toBeInTheDocument();
    choose('Your Side', 'foot');
    choose('Height', 'high');
    choose('Road', 'on');
    for (const key of KEYS) expect(last().site).not.toHaveProperty(key);
  });

  it('has its reason on a hexagon, and is no entry without the shapes', () => {
    const { unmount } = render(<Form shapes />);
    expect(entry('Landform', 'Mountain Climb')).toHaveTextContent(
      'A mountain climb needs a long or wide map.',
    );
    unmount();
    render(<Form />);
    expect(entry('Landform', 'Mountain Climb')).toBeUndefined();
  });
});

it('offers no shape, and takes no code of a rectangle, unless the page does', () => {
  render(<Form />);
  expect(screen.queryByLabelText('Map Shape')).toBeNull();
  expect(screen.queryByText(/hexes apart/)).toBeNull();
  for (const shape of ['long', 'wide', 'greatLong', 'greatWide'] as const)
    for (const landform of [
      'valley',
      'mountain_side',
      'mountain_climb',
    ] as const) {
      const size = RECTANGLE_SIZES[shape];
      const { recipe } = changeSite({ recipe: FIRST }, undefined, {
        choices: { landform, water: undefined },
        size,
      });
      useMapCode(recipeText(recipe));
      expect(field('Map Code')).toHaveAccessibleDescription(
        'This map code is of a long or wide map. It cannot be used here.',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    }
  expect(onChange).not.toHaveBeenCalled();
});

it('builds the site of the woods and hills chosen', () => {
  render(<Form />);
  choose('Woods', 'more');
  choose('Hills', 'less');
  expect(last()).toEqual(made({}, { woods: 'more', hills: 'less' }));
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

it('keeps the water where it is offered, else draws it and says why', () => {
  render(<Form />);
  pick('Landform', 'Hills');
  expect(list('Water')).toHaveTextContent(/^River$/);
  pick('Water', 'Lake');
  pick('Landform', 'Plain');
  expect(last()).toEqual(made({ landform: 'plain', water: 'lake' }));
  expect(screen.queryByText(/dropped/)).toBeNull();
  pick('Landform', 'Valley');
  expect(
    screen.getByText('Lake dropped: a valley cannot have a lake.'),
  ).toBeVisible();
  expect(list('Water')).toHaveTextContent('Random');
  expect(readSite({ recipe: last() }).choices).toEqual({
    climate: 'temperate',
    landform: 'valley',
  });
  // Said of that change, and of no other.
  choose('Woods', 'more');
  expect(screen.queryByText(/dropped/)).toBeNull();
});

it('gives up only what the climate forbids', () => {
  render(<Form />);
  pick('Climate', 'Frozen');
  expect(
    screen.getByText('River dropped: rivers freeze below 0 °C.'),
  ).toBeVisible();
  expect(list('Landform')).toHaveTextContent(/^Valley$/);
  expect(list('Climate')).toHaveTextContent(/^Frozen$/);
});

it('says each choice that one change gives up, and none given up before', () => {
  const said = () =>
    screen.queryAllByText(/dropped:/).map((line) => line.textContent);
  const { unmount } = render(<Form />);
  pick('Climate', 'Scorched');
  expect(said()).toEqual([
    'River dropped: a scorched site has no river.',
    'Valley dropped: a scorched site has no valley.',
  ]);
  unmount();

  // Frozen has let the river go already, so Scorched has only the valley to say.
  render(<Form />);
  pick('Climate', 'Frozen');
  pick('Climate', 'Scorched');
  expect(said()).toEqual(['Valley dropped: a scorched site has no valley.']);
});

it('keeps an entry that is off in the list, with its reason, and closed', () => {
  render(<Form />);
  const lake = entry('Water', 'Lake');
  expect(lake).toHaveAttribute('aria-disabled', 'true');
  expect(lake).toHaveTextContent('A valley cannot have a lake.');
  // The reason is part of the name a screen reader says.
  expect(lake).toHaveAccessibleName('Lake. A valley cannot have a lake.');
  expect(within(lake).getByText('A valley cannot have a lake.')).toBeVisible();
  fireEvent.click(lake);
  expect(onChange).not.toHaveBeenCalled();
  expect(list('Water')).toHaveAttribute('aria-expanded', 'true');
});

it('puts Any first, and leaves the value to the map number with it', () => {
  render(<Form />);
  for (const name of ['Climate', 'Landform', 'Water']) {
    expect(entries(name)[0]).toHaveTextContent('Any');
    fireEvent.keyDown(list(name), { key: 'Escape' });
  }
  pick('Landform', 'Any');
  expect(readSite({ recipe: last() }).choices).toEqual({
    climate: 'temperate',
    water: 'river',
  });
  expect(entries('Landform')[0]).toHaveAttribute('aria-selected', 'true');
  const landforms = new Set<string>();
  for (let number = 1; number <= 12; number++) {
    choose('Map Number', String(number));
    landforms.add(last().site.landform);
  }
  expect(landforms.size).toBeGreaterThan(2);
});

it('offers a town where one can stand, and names it in the folded line', () => {
  render(<Form />);
  pick('Settlement', 'Town');
  expect(last().site.settlement).toBe('town');
  expect(screen.getByRole('button', { name: /, Town, / })).toBeVisible();
  pick('Landform', 'Mountains');
  expect(last().site.settlement).toBe('none');
  expect(screen.getByText(/^Town dropped: /)).toBeVisible();
});

const MOON: IClimateFacts = {
  id: 'a-moon',
  pressure: 'vacuum',
  celsius: -20,
  water: 0,
  life: 'none',
  kind: 'terrestrial',
  unpublished: ['pressure', 'taint'],
};

it('says where a value comes from, and explains the word in the list', () => {
  const there = changeSite({ recipe: FIRST }, undefined, {
    world: { facts: MOON },
  });
  render(<Form first={there.recipe} facts={MOON} />);
  expect(list('Climate')).toHaveTextContent('AirlessFrom Planet, Unpublished');
  expect(list('Climate')).toHaveAccessibleDescription(
    'From Planet, Unpublished: in the data of this world, but no published book gives it.',
  );
  expect(list('Landform')).toHaveTextContent('Random');
  expect(list('Landform')).toHaveAccessibleDescription(
    'Random: the map number decides it.',
  );
  expect(entry('Water', 'River')).toHaveTextContent(
    'There is no water without air.',
  );
  expect(entry('Climate', 'Frozen')).toHaveTextContent(
    'This world has no frozen climate.',
  );
});

it('disables Woods where nothing grows, with its reason', () => {
  render(<Form />);
  expect(field('Woods')).toBeEnabled();
  pick('Climate', 'Scorched');
  expect(field('Woods')).toBeDisabled();
  expect(field('Woods')).toHaveAccessibleDescription('Nothing grows here.');
  // Under the field, so that it stays level with Hills.
  expect(
    field('Woods').compareDocumentPosition(
      screen.getByText('Nothing grows here.'),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('leaves woods out of the folded line where nothing grows', () => {
  render(<Form />);
  choose('Woods', 'more');
  choose('Hills', 'more');
  pick('Climate', 'Scorched');
  // Between them stand the landform and water drawn, whichever they are.
  const line = screen.getByRole('button', { name: /^Scorched, / });
  expect(line).toHaveTextContent(/, Small, More Hills$/);
  expect(line).not.toHaveTextContent('Woods');
});

it('keeps the woods chosen where nothing grows, and gives them back', () => {
  render(<Form />);
  choose('Woods', 'more');
  const before = last();
  pick('Climate', 'Scorched');
  expect(field('Woods')).toBeDisabled();
  expect(field('Woods')).toHaveDisplayValue('More');
  pick('Climate', 'Temperate');
  pick('Landform', 'Valley');
  pick('Water', 'River');
  expect(field('Woods')).toHaveDisplayValue('More');
  expect(last()).toEqual(before);
});

it('keeps the woods chosen while a number is typed through a bare place', () => {
  // Number 1 of any climate may be bare, and 1 comes before 12.
  const start = made({ climate: undefined }, { woods: 'more' });
  const bare = Array.from({ length: 9 }, (_, i) => i + 1).find(
    (seed) =>
      siteProfile(undefined, seed, readSite({ recipe: start }).choices, 8)
        .vegetation === 0,
  )!;
  const grown = Array.from({ length: 10 }, (_, i) => bare * 10 + i).find(
    (seed) =>
      siteProfile(undefined, seed, readSite({ recipe: start }).choices, 8)
        .vegetation > 0,
  )!;
  render(<Form first={start} />);
  choose('Map Number', String(bare));
  expect(field('Woods')).toBeDisabled();
  choose('Map Number', String(grown));
  expect(field('Woods')).toHaveDisplayValue('More');
});

it('does not ask for the lists again while a number is typed', () => {
  render(<Form />);
  const asked = jest.mocked(siteOptions);
  asked.mockClear();
  for (const number of ['4', '42', '421']) choose('Map Number', number);
  expect(asked).not.toHaveBeenCalled();
  pick('Climate', 'Wet');
  expect(asked).toHaveBeenCalled();
});

const MOON_PLACE: IMapPlace = { system: 'a-moon', date: '3025-01-01' };
/** A star map whose every planet is the airless moon. */
const planetsOf = (facts?: IClimateFacts): IPlanets => ({
  state: 'ready',
  open: jest.fn(),
  retry: jest.fn(),
  systems: [
    {
      id: 'a-moon',
      name: 'A Moon',
      x: 0,
      y: 0,
      factionId: 'none',
    } as unknown as IStarSystem,
  ],
  selected: undefined,
  facts,
  factsOf: () => MOON,
  placeOf: () => undefined,
});
const goToMoon = () => {
  const planet = screen.getByRole('combobox', { name: 'Planet' });
  fireEvent.focus(planet);
  fireEvent.change(planet, { target: { value: 'A Moon' } });
  fireEvent.click(screen.getAllByRole('option')[0]!);
};
const FOLLOWS = 'Climate now follows the planet.';

describe('a planet chosen', () => {
  it('decides the climate, and says so where one was chosen', () => {
    render(<Form planets={planetsOf()} />);
    goToMoon();
    const { recipe, place } = onChange.mock.calls.at(-1)![1] as IMapChoice;
    expect(place).toEqual(MOON_PLACE);
    expect(readSite({ recipe }, MOON).choices.climate).toBeUndefined();
    expect(recipe.site.climate).toBe('airless');
    expect(screen.getByText(FOLLOWS)).toBeVisible();
  });

  it('says nothing of the climate where none was chosen', () => {
    render(<Form first={made({ climate: undefined })} planets={planetsOf()} />);
    goToMoon();
    expect(last().site.climate).toBe('airless');
    expect(screen.queryByText(FOLLOWS)).toBeNull();
  });

  it('leaves a locked climate as it is', () => {
    render(<Form planets={planetsOf()} locked={{ climate: 'the host' }} />);
    goToMoon();
    expect(screen.queryByText(FOLLOWS)).toBeNull();
    expect(
      onChange.mock.calls.every(
        ([recipe]) => recipe.site.climate === 'temperate',
      ),
    ).toBe(true);
  });

  it('is refused where a locked value has no place on it', () => {
    render(<Form planets={planetsOf()} locked={{ water: 'the host' }} />);
    goToMoon();
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByText('Not changed. There is no water without air.'),
    ).toBeVisible();
    expect(screen.queryByText(FOLLOWS)).toBeNull();
  });

  it('holds every choice while the star map is not to be had', () => {
    const planets = { ...planetsOf(), state: 'failed' as const };
    const there = changeSite({ recipe: FIRST }, undefined, {
      world: { facts: MOON },
    });
    render(<Form first={there.recipe} place={MOON_PLACE} planets={planets} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The star map could not be loaded. Try again, or remove the planet to change this map.',
    );
    expect(screen.queryByPlaceholderText(/Loading/)).toBeNull();
    for (const name of ['Climate', 'Landform', 'Water'])
      expect(list(name)).toBeDisabled();
    for (const name of ['Size', 'Woods', 'Hills', 'Map Number'])
      expect(field(name)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(planets.retry).toHaveBeenCalled();
    // The way out that the sentence names.
    fireEvent.click(screen.getByRole('button', { name: 'No Planet' }));
    expect(onChange.mock.calls.at(-1)![1].place).toBeUndefined();
    for (const name of ['Climate', 'Landform', 'Water'])
      expect(list(name)).toBeEnabled();
    for (const name of ['Size', 'Hills', 'Map Number'])
      expect(field(name)).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^The star map could not be loaded\.Try Again$/,
    );
  });

  it('is asked for by a search field', () => {
    render(<Form planets={planetsOf()} />);
    const planet = screen.getByRole('combobox', { name: 'Planet' });
    expect(planet).toHaveAttribute('placeholder', 'Search Planets');
    expect(
      planet.parentElement!.querySelector('[data-icon-name="search"]'),
    ).not.toBeNull();
  });
});

describe('locked', () => {
  it('shows the value and who set it, without a control', () => {
    render(
      <Form
        locked={{
          climate: 'the host',
          landform: 'the host',
          size: 'the contract',
          woods: 'the host',
          number: 'the host',
        }}
      />,
    );
    for (const name of ['Climate', 'Landform', 'Size', 'Woods', 'Map Number'])
      expect(screen.queryByLabelText(name)).toBeNull();
    expect(screen.getAllByText('Set by the host')).toHaveLength(4);
    expect(screen.getByText('Small, Radius 8')).toBeVisible();
    expect(screen.getByText('Set by the contract')).toBeVisible();
    // A code would bring another map.
    expect(
      screen.queryByRole('button', { name: 'More Map Actions' }),
    ).toBeNull();
    // What is not locked still works.
    expect(list('Water')).toBeEnabled();
  });

  it('keeps a locked value over every other change', () => {
    render(<Form locked={{ water: 'the host' }} />);
    const frozen = entry('Climate', 'Frozen');
    expect(frozen).toHaveTextContent('Rivers freeze below 0 °C.');
    fireEvent.click(frozen);
    expect(onChange).not.toHaveBeenCalled();
    pick('Climate', 'Any');
    for (let number = 2; number < 12; number++) {
      choose('Map Number', String(number));
      expect(last().site.water).toBe('river');
    }
  });

  it('keeps a locked value that was drawn when the number changes', () => {
    const drawn = made({ landform: undefined, water: undefined });
    render(<Form first={drawn} locked={{ landform: 'the host' }} />);
    for (let number = 2; number < 12; number++) {
      choose('Map Number', String(number));
      expect(last().site.landform).toBe(drawn.site.landform);
    }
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
    site: siteProfile(undefined, 4000000000, {}, 17),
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
  expect(field('Hills')).toHaveDisplayValue('Usual');
});

it('names a site of a code that no choice makes, and keeps it', () => {
  const own = { ...FIRST, site: { ...FIRST.site, relief: 0.9 } };
  render(<Form first={own} />);
  expect(field('Hills')).toHaveDisplayValue('From Code');
  choose('Size', '12');
  expect(last().site.relief).toBe(0.9);
});

it('keeps an old site until a choice is changed, then makes it by the rules', () => {
  render(<Form first={OLD} />);
  expect(field('Woods')).toHaveDisplayValue('From Code');
  choose('Map Number', '9');
  expect(last()).toEqual({ ...OLD, seed: 9 });
  choose('Map Number', '1');
  pick('Landform', 'Hills');
  expect(last()).toEqual(made({ landform: 'hills' }));
  expect(field('Woods')).toHaveDisplayValue('Usual');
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
  pick('Landform', 'Hills');
  expect(last()).toEqual(
    made({ landform: 'hills' }, { woods: 'more', hills: 'less' }),
  );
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
    <MapSiteForm
      value={{ recipe: FIRST }}
      onChange={onChange}
      open
      onOpen={jest.fn()}
    />,
  );
  choose('Map Number', '');
  view.rerender(
    <MapSiteForm
      value={{ recipe: { ...FIRST, seed: 42 } }}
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
  const why = 'Mountains need a map of radius 8 or more.';
  expect(entry('Landform', 'Mountains')).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(entry('Landform', 'Mountains')).toHaveTextContent(why);
  choose('Size', '8');
  expect(entry('Landform', 'Mountains')).not.toHaveTextContent(why);
});

it('gives up mountains for a tiny map and says so', () => {
  render(<Form first={made({ landform: 'mountains', water: undefined })} />);
  choose('Size', '5');
  expect(last().radius).toBe(5);
  expect(last().site.landform).not.toBe('mountains');
  expect(
    screen.getByText(
      'Mountains dropped: mountains need a map of radius 8 or more.',
    ),
  ).toBeInTheDocument();
});

it('names a dry bed a dry river bed, in the list, the field and the summary', () => {
  render(
    <Form
      first={made({ climate: 'desert', landform: 'canyon', water: undefined })}
    />,
  );
  pick('Water', 'Dry River Bed');
  expect(last().site).toMatchObject({ landform: 'canyon', water: 'dry_bed' });
  expect(list('Water')).toHaveTextContent('Dry River Bed');
  expect(
    screen.getByRole('button', {
      name: 'Desert, Canyon, Dry River Bed, Small',
    }),
  ).toBeInTheDocument();
});

it('says No Water for a dry site, in the summary and when it is given up', () => {
  render(<Form first={made({ landform: 'plain', water: 'none' })} />);
  expect(
    screen.getByRole('button', { name: 'Plain, No Water, Small' }),
  ).toBeInTheDocument();
  expect(list('Water')).toHaveTextContent(/^None$/);
  pick('Landform', 'Valley');
  expect(
    screen.getByText('No Water dropped: a valley needs water.'),
  ).toBeVisible();
});

it('names a dry bed that is given up as the field did', () => {
  render(
    <Form
      first={made({ climate: 'desert', landform: 'canyon', water: 'dry_bed' })}
    />,
  );
  pick('Climate', 'Airless');
  expect(
    screen.getByText('Dry River Bed dropped: there is no dry bed without air.'),
  ).toBeVisible();
});

describe('Works', () => {
  const NOTE = "Earth banks that cover 'Mechs, with bunkers for troops.";
  const works = { kind: 'ramparts', holder: 'south' } as const;

  it('lays ramparts for the player, and takes them away again', () => {
    render(<Form offersWorks />);
    expect(field('Works')).toHaveDisplayValue('None');
    expect(
      Array.from(
        field('Works').querySelectorAll('option'),
        (o) => o.textContent,
      ),
    ).toEqual(['None', 'Ramparts', 'Ramparts and Trenches']);
    expect(field('Works')).not.toHaveAccessibleDescription();

    choose('Works', 'ramparts');
    expect(last()).toEqual({ ...FIRST, works });
    expect(field('Works')).toHaveAccessibleDescription(NOTE);

    choose('Works', 'none');
    expect(last()).toStrictEqual(FIRST);
  });

  it('lays trenches with the ramparts, and names both', () => {
    const both = { kind: 'ramparts_and_trenches', holder: 'south' } as const;
    render(<Form offersWorks />);
    choose('Works', 'ramparts_and_trenches');
    expect(last()).toEqual({ ...FIRST, works: both });
    expect(field('Works')).toHaveAccessibleDescription(
      "Earth banks that cover 'Mechs, with bunkers and trenches for troops.",
    );
    expect(
      screen.getByRole('button', { name: /, Ramparts and Trenches$/ }),
    ).toBeInTheDocument();
    choose('Works', 'ramparts');
    expect(last()).toEqual({ ...FIRST, works });

    openCodeDialog();
    useCode(recipeText({ ...FIRST, works: both }));
    expect(field('Works')).toHaveDisplayValue('Ramparts and Trenches');
  });

  it('has none where they find no room, says why, and gives them back', () => {
    render(<Form offersWorks />);
    choose('Works', 'ramparts');
    choose('Size', '5');
    expect(last()).not.toHaveProperty('works');
    expect(field('Works')).toBeDisabled();
    expect(field('Works')).toHaveDisplayValue('None');
    expect(field('Works')).toHaveAccessibleDescription(
      'Ramparts in a valley need a map of radius 8 or more.',
    );
    pick('Landform', 'Plain');
    expect(field('Works')).toBeEnabled();
    expect(last().works).toEqual(works);
    choose('Size', '8');
    pick('Landform', 'Canyon');
    expect(last()).not.toHaveProperty('works');
    expect(field('Works')).toHaveAccessibleDescription(
      'Ramparts cannot be laid in a canyon yet.',
    );
  });

  it('has none on a long map, and gives them back to a hexagon', () => {
    render(<Form offersWorks shapes />);
    choose('Works', 'ramparts');
    choose('Map Shape', 'long');
    expect(last()).not.toHaveProperty('works');
    expect(field('Works')).toBeDisabled();
    expect(field('Works')).toHaveAccessibleDescription(
      'A long or wide map cannot have ramparts yet.',
    );
    choose('Map Shape', 'hexagon');
    expect(last()).toEqual({ ...FIRST, works });
  });

  it('keeps the choice when another setting changes, and names it', () => {
    render(<Form offersWorks />);
    choose('Works', 'ramparts');
    pick('Landform', 'Plain');
    pick('Settlement', 'None');
    choose('Woods', 'more');
    choose('Size', '12');
    choose('Map Number', '9');
    expect(last().works).toEqual(works);
    expect(
      screen.getByRole('button', {
        name: 'Plain, River, Medium, More Woods, Ramparts',
      }),
    ).toBeInTheDocument();
  });

  it('takes a code with ramparts where they are offered', () => {
    render(<Form offersWorks />);
    openCodeDialog();
    useCode(recipeText({ ...FIRST, works }));
    expect(last()).toEqual({ ...FIRST, works });
    expect(field('Works')).toHaveDisplayValue('Ramparts');
  });

  it('is not offered elsewhere, and a code with ramparts is refused there', () => {
    render(<Form />);
    expect(screen.queryByLabelText('Works')).toBeNull();
    openCodeDialog();
    useCode(recipeText({ ...FIRST, works }));
    expect(field('Map Code')).toHaveAccessibleDescription(
      'Ramparts can only be laid in the sandbox for now.',
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});
