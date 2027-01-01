/** Editing an encounter in place: what is sent, and what survives leaving. */
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { EncounterRulesSection } from '@/pages-modules/gameplay/encounters/EncounterRulesSection';
import { useEncounterEdits } from '@/pages-modules/gameplay/encounters/useEncounterEdits';
import { useEncounterStore } from '@/stores/useEncounterStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IVictoryCondition,
} from '@/types/encounter';

const encounter: IEncounter = {
  id: 'enc-1',
  name: 'Night Raid',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 6,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  optionalRules: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

interface Request {
  readonly method: string;
  readonly keepalive: boolean;
  readonly answer: () => void;
  readonly drop: () => void;
}
let requests: Request[];
/** What each change sent. */
let bodies: unknown[];
let stored: IEncounter;
let refusal: string | null;

const turnLimit = (conditions: readonly IVictoryCondition[]) =>
  conditions.find((c) => c.type === VictoryConditionType.TurnLimit)?.turnLimit;
const storedLimit = () => turnLimit(stored.victoryConditions);
const sent = () => requests.map((r) => r.method);
const store = () => useEncounterStore.getState();
const other = { ...encounter, id: 'enc-2', name: 'Other' };

/** A server that stores a save when it arrives and answers when told to. */
beforeEach(() => {
  requests = [];
  bodies = [];
  stored = encounter;
  refusal = null;
  global.fetch = jest.fn((_url: string, init?: RequestInit) => {
    const isPatch = init?.method === 'PATCH';
    if (isPatch) bodies.push(JSON.parse(String(init.body)));
    if (isPatch && !refusal)
      stored = { ...stored, ...JSON.parse(String(init.body)) };
    const reply = init?.method
      ? refusal
        ? { success: false, error: refusal }
        : { success: true, encounter: stored }
      : { encounters: [stored, other], count: 2, rawForceIds: {} };
    return new Promise((resolve, reject) =>
      requests.push({
        method: init?.method ?? 'GET',
        keepalive: init?.keepalive === true,
        answer: () => resolve({ ok: true, json: async () => reply }),
        drop: () => reject(new TypeError('Failed to fetch')),
      }),
    );
  }) as unknown as typeof fetch;
  useEncounterStore.setState({
    encounters: [other, encounter],
    rawForceIds: {},
    error: null,
  });
});

/** Answers everything sent until nothing new is sent. */
async function answerAll(): Promise<void> {
  for (let answered = -1; answered !== requests.length; ) {
    answered = requests.length;
    await act(async () => requests.forEach((r) => r.answer()));
  }
}

afterEach(answerAll);

function Rules(): React.ReactElement {
  const current = useEncounterStore((s) => s.getEncounter(encounter.id));
  return (
    <EncounterRulesSection
      encounter={current ?? encounter}
      onSave={(edit) => store().updateEncounter(encounter.id, edit)}
    />
  );
}

async function typeFifteen(): Promise<{
  limit: HTMLElement;
  unmount: () => void;
}> {
  const { unmount } = render(<Rules />);
  fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
  const limit = screen.getByLabelText('Max Turns');
  await act(async () => {
    fireEvent.change(limit, { target: { value: '1' } });
    fireEvent.change(limit, { target: { value: '15' } });
  });
  return { limit, unmount };
}

const leavePage = (event = 'pagehide') =>
  window.dispatchEvent(new Event(event));

describe('typing a turn limit', () => {
  it('asks for no encounter list', async () => {
    const { limit } = await typeFifteen();
    await answerAll();
    expect(storedLimit()).toBe(15);
    expect(limit).toHaveValue(15);
    expect(sent()).toEqual(['PATCH', 'PATCH']);
  });

  it('sends what is typed during a save with the next one', async () => {
    const { limit } = await typeFifteen();
    fireEvent.change(limit, { target: { value: '16' } });
    fireEvent.change(limit, { target: { value: '17' } });
    fireEvent.click(screen.getAllByRole('switch', { hidden: true })[0]);
    await answerAll();
    expect(limit).toHaveValue(17);
    expect(storedLimit()).toBe(17);
    expect(stored.optionalRules).toHaveLength(1);
    expect(sent()).toEqual(['PATCH', 'PATCH']);
  });

  // A tab that closes does not always get to its pagehide.
  it.each(['beforeunload', 'pagehide'])(
    'stores the last value when the page is left before the first save is answered (%s)',
    async (event) => {
      await typeFifteen();
      expect(storedLimit()).toBe(1);
      leavePage(event);
      expect(storedLimit()).toBe(15);
      expect(requests.at(-1)?.keepalive).toBe(true);
    },
  );

  it('stores the last value when an in-app link was followed first', async () => {
    const { unmount } = await typeFifteen();
    unmount();
    leavePage();
    expect(storedLimit()).toBe(15);
  });

  it('sends nothing on leaving once everything is stored', async () => {
    await typeFifteen();
    await answerAll();
    const before = requests.length;
    leavePage('beforeunload');
    leavePage();
    expect(requests).toHaveLength(before);
  });

  it('sends each unsaved setting alone on leaving', async () => {
    await typeFifteen();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch', { hidden: true })[0]);
    });
    const before = requests.length;
    leavePage();
    expect(requests).toHaveLength(before + 2);
    expect(storedLimit()).toBe(15);
    expect(stored.optionalRules).toHaveLength(1);
  });

  it('keeps the value over a dropped connection and saves it again', async () => {
    jest.useFakeTimers();
    try {
      const { limit } = await typeFifteen();
      await act(async () => requests[0].drop());
      expect(store().error).toMatch(/Saving again/);
      expect(limit).toHaveValue(15);
      await act(async () => jest.advanceTimersByTimeAsync(2000));
      await answerAll();
      expect(storedLimit()).toBe(15);
      expect(limit).toHaveValue(15);
      expect(store().error).toBeNull();
      expect(sent()).toEqual(['PATCH', 'PATCH', 'PATCH']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows the stored value and the reason when the save is refused', async () => {
    refusal = 'Cannot update a launched encounter';
    const { limit } = await typeFifteen();
    await answerAll();
    expect(limit).toHaveValue(null);
    expect(store().error).toBe(refusal);
    expect(sent()).toEqual(['PATCH', 'PATCH']);
  });
});

/** As the setting of a closing page: a large board does not fit in it. */
it('sends no board on leaving that is stored already, and one that is not', async () => {
  const board = {
    name: 'Ridge',
    radius: 6,
    width: 13,
    height: 13,
    hexesOutside: 0,
    hexes: [],
    leftOut: [],
    simplified: [],
  };
  const boarded = { ...encounter.mapConfig, board };
  const onBoard = { ...encounter, mapConfig: boarded };
  useEncounterStore.setState({ encounters: [onBoard] });
  const { result } = renderHook(() =>
    useEncounterEdits(encounter.id, async (edit) => {
      await store().updateEncounter(encounter.id, edit);
    }),
  );
  const left = () => {
    leavePage();
    return bodies.at(-1);
  };
  act(() => result.current.change({ mapConfig: { ...boarded, radius: 8 } }));
  expect(left()).toEqual({ mapConfig: { ...encounter.mapConfig, radius: 8 } });
  const other = { ...board, name: 'Valley' };
  act(() => result.current.change({ mapConfig: { ...boarded, board: other } }));
  expect(left()).toEqual({ mapConfig: { ...boarded, board: other } });
});

it('sends the stored board on leaving while a save replaces it', async () => {
  const boardNamed = (name: string) => ({
    name,
    radius: 6,
    width: 13,
    height: 13,
    hexesOutside: 0,
    hexes: [],
    leftOut: [],
    simplified: [],
  });
  const boarded = { ...encounter.mapConfig, board: boardNamed('Ridge') };
  useEncounterStore.setState({
    encounters: [{ ...encounter, mapConfig: boarded }],
  });
  const { result } = renderHook(() =>
    useEncounterEdits(encounter.id, async (edit) => {
      await store().updateEncounter(encounter.id, edit);
    }),
  );
  act(() =>
    result.current.change({
      mapConfig: { ...boarded, board: boardNamed('Valley') },
    }),
  );
  act(() => result.current.change({ mapConfig: boarded }));
  leavePage();
  expect(bodies.at(-1)).toEqual({ mapConfig: boarded });
});

describe('one changed encounter', () => {
  it('goes first in the list, with its stored force ids', async () => {
    const force = {
      forceId: 'force-1',
      forceName: 'Lance',
      totalBV: 1,
      unitCount: 1,
    };
    stored = { ...encounter, playerForce: force };
    const saving = store().setPlayerForce(encounter.id, 'force-1');
    await answerAll();
    expect(await saving).toBe(true);
    expect(store().encounters).toEqual([stored, other]);
    expect(store().rawForceIds[encounter.id]).toEqual({
      playerForceId: 'force-1',
      opponentForceId: null,
    });
    expect(sent()).toEqual(['PUT']);
  });

  it.each([
    ['a named force is missing', { ...encounter, opponentForce: null }],
    ['the encounter is not in the list', { ...encounter, id: 'enc-3' }],
  ])('reloads the list when %s', async (_name, answered) => {
    stored = answered as IEncounter;
    const saving = store().setPlayerForce(encounter.id, 'force-1');
    await answerAll();
    await saving;
    expect(sent()).toEqual(['PUT', 'GET']);
  });

  it('shows the newer of two changes answered in reverse order', async () => {
    const saving = [
      store().updateEncounter(encounter.id, { name: 'Older' }),
      store().updateEncounter(encounter.id, { name: 'Newer' }),
    ];
    await act(async () => requests[1].answer());
    await answerAll();
    await Promise.all(saving);
    expect(store().encounters).toEqual([stored, other]);
    expect(store().getEncounter(encounter.id)?.name).toBe('Newer');
  });

  it('is not undone by a list that was read before it', async () => {
    const loading = store().loadEncounters();
    const saving = store().updateEncounter(encounter.id, { name: 'New' });
    await act(async () => requests[1].answer());
    await answerAll();
    await Promise.all([loading, saving]);
    expect(store().getEncounter(encounter.id)?.name).toBe('New');
    expect(sent()).toEqual(['GET', 'PATCH', 'GET']);
  });
});
