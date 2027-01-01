const KEY = 'mekstation.multiplayer.matchDraft';

/** A fresh copy of the module, as after a reload of the page. */
function reload(): typeof import('../matchDraft') {
  let copy: typeof import('../matchDraft') | undefined;
  jest.isolateModules(() => {
    copy = jest.requireActual('../matchDraft');
  });
  if (!copy) throw new Error('module did not load');
  return copy;
}

describe('matchDraft', () => {
  beforeEach(() => sessionStorage.clear());

  it('keeps the settings and the seats over a reload', () => {
    const before = reload();
    before.updateMatchDraft({
      layout: '4v4',
      mapRadius: 12,
      seats: { 'bravo-4': { unitRef: 'locust-lct-1v' } },
    });

    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    expect(kept).toMatchObject({
      layout: '4v4',
      mapRadius: 12,
      seats: { 'bravo-4': { unitRef: 'locust-lct-1v' } },
    });
    // The next page adds to what is stored, it does not start over.
    reload().updateMatchDraft({ turnLimit: 9 });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({
      ...kept,
      turnLimit: 9,
    });
  });

  it.each(['not json', '{"layout":"ffa-4"}', '{"layout":"1v1"}'])(
    'starts new when %s is stored',
    (text) => {
      sessionStorage.setItem(KEY, text);
      reload().updateMatchDraft({ turnLimit: 9 });
      expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({
        layout: '1v1',
        displayName: null,
        mapRadius: 8,
        turnLimit: 9,
        optionalRules: [],
        seats: {},
      });
    },
  );

  it('keeps how a generated map was made, and opens a draft from before it', () => {
    const origin = { recipe: { seed: 7 }, hexesHash: '0123abcd' };
    const place = { system: 'galatea', date: '3050-01-01' };
    reload().updateMatchDraft({ origin, place } as never);
    reload().updateMatchDraft({ turnLimit: 9 });
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    expect(kept).toMatchObject({ origin, place, turnLimit: 9 });

    const { origin: _origin, place: _place, ...older } = kept;
    sessionStorage.setItem(KEY, JSON.stringify(older));
    reload().updateMatchDraft({ turnLimit: 10 });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({
      ...older,
      turnLimit: 10,
    });
  });

  it('sets up one person against three computers', () => {
    const draft = reload();
    draft.updateMatchDraft({
      hiddenInformation: 'identified',
      turnLimit: 9,
      seats: { 'bravo-1': { unitRef: 'locust-lct-1v', playedBy: 'here' } },
    });
    draft.draftFreeForAll();
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    expect(kept).toMatchObject({ layout: 'ffa-4', turnLimit: 9 });
    expect(kept).not.toHaveProperty('hiddenInformation');
    expect(kept.seats['bravo-1'].unitRef).toBe('locust-lct-1v');
    expect(
      ['alpha-1', 'bravo-1', 'charlie-1', 'delta-1'].map((slotId) =>
        draft.seatPlayer(kept, slotId),
      ),
    ).toEqual(['here', 'computer', 'computer', 'computer']);
  });

  it('gives the seats of every unit to the host, and one in a free-for-all', () => {
    const draft = reload();
    const sides = { layout: '1v2', unitsPerPlayer: 2, seats: {} } as const;
    expect(draft.seatLayout(sides)).toBe('2v4');
    expect(
      ['alpha-1', 'alpha-2', 'bravo-1'].map((slotId) =>
        draft.seatPlayer(sides, slotId),
      ),
    ).toEqual(['here', 'here', 'invite']);
    expect(draft.unitsFit({ ...sides, layout: '1v3' })).toBe(false);
    expect(draft.seatLayout({ ...sides, layout: 'ffa-3' })).toBe('ffa-3');
  });

  it('keeps the loaded board over a reload', () => {
    const board = {
      name: 'Lakes',
      radius: 5,
      width: 11,
      height: 11,
      hexesOutside: 0,
      hexes: [],
      leftOut: [],
      simplified: [],
    } as const;
    reload().updateMatchDraft({ board });
    reload().updateMatchDraft({ turnLimit: 9 });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toMatchObject({
      board,
      turnLimit: 9,
    });
  });

  it('gives back the saved pilot of a seat the smaller size lacks', () => {
    const draft = reload();
    draft.updateMatchDraft({
      layout: '2v2',
      seats: {
        'alpha-1': { savedPilotId: 'ann' },
        'alpha-2': { savedPilotId: 'ray', unitRef: 'locust-lct-1v' },
      },
    });
    draft.updateMatchDraft({ layout: '1v1' });
    draft.updateMatchDraft({ layout: '2v2' });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null').seats).toEqual({
      'alpha-1': { savedPilotId: 'ann' },
      'alpha-2': { unitRef: 'locust-lct-1v' },
    });
  });
});
