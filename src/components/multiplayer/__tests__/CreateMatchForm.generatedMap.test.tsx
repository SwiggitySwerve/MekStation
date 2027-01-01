/**
 * Choosing a generated map for a hosted match: the real form, draft and
 * generator, and the request that creates the match.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import {
  updateMatchDraft,
  useMatchDraft,
  type IMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createMatch } from '@/pages-modules/multiplayer/createMatch';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import { guaranteeFaults } from '@/utils/gameplay/battlefield/guarantees';
import { originOf } from '@/utils/gameplay/battlefield/origin';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { CreateMatchForm } from '../CreateMatchForm';

const BOARD = {
  name: 'Lakes',
  radius: 5,
  width: 11,
  height: 11,
  hexesOutside: 0,
  hexes: [],
  leftOut: [],
  simplified: [],
} as const;

let draft: IMatchDraft;
const onSubmit = jest.fn();
function Form(): React.ReactElement {
  draft = useMatchDraft();
  return (
    <CreateMatchForm
      draft={draft}
      onChange={updateMatchDraft}
      onSubmit={onSubmit}
    />
  );
}

function open(start: Partial<IMatchDraft> = {}) {
  updateMatchDraft({
    layout: '1v1',
    mapRadius: 8,
    board: undefined,
    origin: undefined,
    place: undefined,
    objective: undefined,
    hiddenInformation: undefined,
    ...start,
  });
  onSubmit.mockClear();
  const view = render(<Form />);
  const fold = screen.getByText(/^Battlefield/).closest('details')!;
  fold.open = true;
  fireEvent(fold, new Event('toggle'));
  return view;
}

const choose = (kind: string) =>
  fireEvent.click(screen.getByRole('tab', { name: kind }));
const create = () =>
  screen.getByRole('button', { name: /^(Choose Units|Create Match)$/ });
const set = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const drawn = () =>
  waitFor(() => expect(create()).toBeEnabled(), { timeout: 20_000 });
const seed = () => draft.origin?.recipe.seed;

/** What is sent to the server for the draft. */
async function sent(): Promise<{ config: Record<string, unknown> }> {
  const fetch = jest.fn(
    async (_url: string, _init: RequestInit) =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ matchId: 'm', roomCode: 'ROOM01', meta: {} }),
      }) as Response,
  );
  const before = global.fetch;
  global.fetch = fetch as unknown as typeof global.fetch;
  try {
    await createMatch(draft, {
      wireToken: 'wire',
      displayName: 'Hana',
    } as Parameters<typeof createMatch>[1]);
  } finally {
    global.fetch = before;
  }
  return JSON.parse(String(fetch.mock.calls[0]?.[1].body));
}

/** Nothing of how the map was made may be in a request. */
const RECIPE = /"(origin|recipe|seed|site|place|hexesHash|generatorVersion)"/;

it('waits for the map, then sends the board the host saw and no recipe', async () => {
  open();
  choose('Generated Maps');
  expect(create()).toBeDisabled();
  expect(create()).toHaveAccessibleDescription('Waiting for the map');
  expect(draft.board).toBeUndefined();
  await drawn();

  const { config } = await sent();
  expect(draft.board?.hexes).toHaveLength(217);
  expect(originOf(draft.board!, draft.origin)).toEqual(draft.origin);
  expect(config).toMatchObject({
    mapRadius: 8,
    board: JSON.parse(JSON.stringify(draft.board)),
    onGeneratedMap: true,
  });
  expect(JSON.stringify(config)).not.toMatch(RECIPE);

  // Away and back: the same map, and the radius typed for the presets.
  const made = draft.board;
  choose('Preset Maps');
  expect((await sent()).config).not.toHaveProperty('board');
  expect((await sent()).config).not.toHaveProperty('onGeneratedMap');
  choose('Generated Maps');
  await drawn();
  expect(draft.board).toEqual(made);
}, 60_000);

it('says so when the radius is no size of a generated map, and keeps it for the presets', async () => {
  open({ mapRadius: 20 });
  choose('Generated Maps');
  await drawn();
  expect(draft.board?.radius).toBe(17);
  expect(
    screen.getByText(
      'Generated maps have no radius 20, so this one has radius 17.',
    ),
  ).toBeVisible();
  choose('Preset Maps');
  expect(screen.getByLabelText('Map Radius')).toHaveValue(20);
  expect((await sent()).config).toMatchObject({ mapRadius: 20 });
}, 60_000);

it('makes the map anew for the rows of hidden sides, before the next click', async () => {
  open();
  choose('Generated Maps');
  await drawn();
  const [before, number] = [draft.board, seed()];
  set('Hidden Information', 'exact');
  // At once: nobody may create the match on the map made for other rows.
  expect(create()).toBeDisabled();
  fireEvent.click(create());
  expect(onSubmit).not.toHaveBeenCalled();
  await drawn();
  expect(seed()).toBe(number);
  expect(draft.board).not.toBe(before);
  expect(screen.getByTestId('map-made-anew')).toHaveTextContent(
    `Map ${number} was made anew`,
  );
  const rows = startRowsOf(hexagonOf(8), hiddenDeployRow(8));
  expect(guaranteeFaults(draft.board!.hexes, hexagonOf(8), rows)).toEqual([]);
}, 60_000);

it('has no generated map for more than two sides, and brings it back for two', async () => {
  open();
  choose('Generated Maps');
  await drawn();
  const made = draft.board;
  set('Team Size', 'ffa-3');
  const tab = screen.getByRole('tab', { name: 'Generated Maps' });
  expect(tab).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Generated maps need two sides.')).toBeVisible();
  fireEvent.click(tab);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(
    'Preset Maps',
  );
  expect(create()).toBeEnabled();
  const { config } = await sent();
  expect(config).not.toHaveProperty('board');
  expect(config).not.toHaveProperty('onGeneratedMap');
  set('Team Size', '2v2');
  expect(tab).toHaveAttribute('aria-selected', 'true');
  await drawn();
  expect(draft.board).toEqual(made);
}, 60_000);

it('sends a loaded board without the word of a generated one', async () => {
  open({ board: BOARD });
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(
    'Load Board',
  );
  expect((await sent()).config).toMatchObject({ mapRadius: 5, board: BOARD });
  expect((await sent()).config).not.toHaveProperty('onGeneratedMap');
  // The board stays the one played until another map is there.
  fireEvent.click(screen.getByRole('button', { name: 'Remove Board' }));
  expect(draft.board).toBeUndefined();
  choose('Load Board');
  expect(create()).toHaveAccessibleDescription(
    'Load a board, or choose another map.',
  );
});

it('takes a board file under Load Board after a generated map', async () => {
  open();
  choose('Generated Maps');
  await drawn();
  const made = draft.board;
  choose('Load Board');
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(
    'Load Board',
  );
  // A generated map is no loaded board: there is none to show or remove.
  expect(screen.queryByRole('button', { name: 'Remove Board' })).toBeNull();
  expect(screen.queryByTestId('hex-0-0')).toBeNull();
  expect(create()).toHaveAccessibleDescription(
    'Load a board, or choose another map.',
  );

  const content = [
    'size 11 11',
    ...Array.from({ length: 121 }, () => 'hex 0101 0 "" ""'),
    'end',
  ].join('\n');
  const file = new File([content], 'Ridge.board');
  // jsdom has no File.text.
  Object.defineProperty(file, 'text', { value: async () => content });
  fireEvent.change(screen.getByTestId('map-board-input'), {
    target: { files: [file] },
  });
  expect(
    await screen.findByRole('button', { name: 'Remove Board' }),
  ).toBeVisible();
  expect(create()).toBeEnabled();
  const { config } = await sent();
  expect(config).toMatchObject({
    mapRadius: 5,
    board: { name: 'Ridge', width: 11 },
  });
  expect(config).not.toHaveProperty('onGeneratedMap');

  choose('Generated Maps');
  await drawn();
  expect(draft.board).toEqual(made);
}, 60_000);

it('offers no ramparts, and refuses a map code with them', async () => {
  open();
  choose('Generated Maps');
  await drawn();
  const made = draft.board;
  expect(screen.queryByLabelText('Works')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Use Map Code' }));
  const code = screen.getByLabelText('Map Code');
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const { recipe } = draft.origin!;
  // Beside a town this size would be refused before the page is asked.
  const site = { ...recipe.site, settlement: 'none' } as const;
  fireEvent.change(code, {
    target: { value: recipeText({ ...recipe, site, works }) },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Use Code' }));
  expect(code).toHaveAccessibleDescription(
    'Ramparts can only be laid in the sandbox for now.',
  );
  expect(create()).toBeEnabled();
  expect(draft.board).toBe(made);
}, 60_000);

it('keeps another day on the same map, and sends no planet', async () => {
  await loadStarMap();
  open();
  choose('Generated Maps');
  await drawn();
  const planet = screen.getByRole('combobox', { name: 'Planet' });
  await act(async () => fireEvent.focus(planet));
  await act(async () => {
    fireEvent.change(planet, { target: { value: 'Tharkad' } });
  });
  await act(async () => {
    fireEvent.click(
      within(screen.getByRole('listbox')).getAllByRole('option')[0]!,
    );
  });
  const placed = (date: string) =>
    waitFor(() => expect(draft.place).toEqual({ system: 'tharkad', date }), {
      timeout: 20_000,
    });
  await placed('3025-01-01');
  await drawn();
  const made = draft.board;
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '3026-01-01' },
    });
  });
  await placed('3026-01-01');
  await drawn();
  expect(draft.board).toEqual(made);
  expect(screen.getByTestId('map-made-anew')).toBeEmptyDOMElement();
  expect(JSON.stringify(await sent())).not.toMatch(/tharkad|3026/);
}, 60_000);

it('opens a stored generated map again after the page was left', async () => {
  const first = open();
  choose('Generated Maps');
  await drawn();
  const made = draft.board;
  first.unmount();
  await act(async () => void render(<Form />));
  expect(
    screen.getByText('Battlefield · Generated Map').closest('details'),
  ).not.toHaveAttribute('open');
  await drawn();
  expect(draft.board).toEqual(made);
}, 60_000);
