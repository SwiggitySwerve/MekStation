import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import {
  Facing,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';

import type { IBattleRoster } from '../requests';

import { BattleViewer } from '../../battleSidesContext';
import { armMountTrial } from '../../miniatureAssets/catalog';
import {
  setMiniatureChoice,
  setMiniaturePaint,
  setMountSwitch,
} from '../../miniatureAssets/preferences';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { sculptPalette } from '../../tabletop/mechPalette';
import {
  BattleMiniatures,
  useBattleMiniatures,
  withBattleMiniatures,
} from '../BattleMiniatures';
import { loadBattleParts } from '../loadBattleParts';
import { displayModels } from '../requests';

jest.mock('../loadBattleParts', () => ({ loadBattleParts: jest.fn() }));
const load = jest.mocked(loadBattleParts);
const token: IMechToken = {
  unitType: TokenUnitType.Mech,
  unitId: 'first',
  side: GameSide.Player,
  name: 'Pilot',
  designation: 'A',
  position: { q: 0, r: 1 },
  facing: Facing.North,
  isDestroyed: false,
  isSelected: false,
  isValidTarget: false,
};
const unit = { id: 'first', side: GameSide.Player, unitRef: 'atlas-as7-d' };
const weapon = { id: 'one', name: 'Medium Laser', location: 'center_torso' };
const open: IBattleRoster = {
  units: [unit],
  playerSide: GameSide.Player,
  fogOfWar: false,
  weapons: { first: [weapon] },
};
const part: IMechPart = {
  id: 'shell',
  size: [2, 2, 2],
  center: [0, 0, 1],
  bevel: 0,
  group: MechPartGroup.Upper,
  material: MechPartMaterial.Armor,
};
function Readout() {
  const models = useBattleMiniatures();
  return (
    <div data-testid="readout">
      {Array.from(models, ([id, m]) =>
        [
          id,
          m.parts[0].id,
          m.pose.headingSteps,
          m.pose.twistSteps,
          m.pose.posture,
        ].join('/'),
      ).join(' ')}
    </div>
  );
}
function board(tokens: readonly IMechToken[], roster = open) {
  return (
    <BattleMiniatures roster={roster} tokens={tokens}>
      <Readout />
    </BattleMiniatures>
  );
}
const result = () => screen.getByTestId('readout').textContent;
beforeEach(() => load.mockReset().mockResolvedValue([part]));
it.each([GameSide.Player, GameSide.Opponent])(
  'repaints an authorised %s model when the viewer changes without loading it again',
  async (side) => {
    const tokens = [{ ...token, side }];
    const roster = { ...open, units: [{ ...unit, side }] };
    function Paint() {
      return (
        <output>
          {JSON.stringify(useBattleMiniatures().get('first')?.palette)}
        </output>
      );
    }
    const painted = (viewer: GameSide | null) => (
      <BattleViewer.Provider value={viewer}>
        <BattleMiniatures tokens={tokens} roster={roster}>
          <Paint />
        </BattleMiniatures>
      </BattleViewer.Provider>
    );
    const { rerender } = render(painted(null));
    const expectPaint = (paint: GameSide) =>
      expect(screen.getByRole('status').textContent).toBe(
        JSON.stringify(sculptPalette(paint, false)),
      );
    await waitFor(() => expectPaint(side));
    rerender(painted(GameSide.Opponent));
    expectPaint(side === GameSide.Player ? GameSide.Opponent : GameSide.Player);
    rerender(painted(GameSide.Player));
    expectPaint(side);
    expect(load).toHaveBeenCalledTimes(1);
  },
);

it('loads nothing outside authorized boards', () => {
  render(<Readout />);
  expect(result()).toBe('');
  expect(load).not.toHaveBeenCalled();
});
it.each(['hidden', 'lastKnown', undefined] as const)(
  'withholds %s under fog before looking at a design',
  async (fogStatus) => {
    render(
      board([{ ...token, fogStatus, lastKnownPosition: { q: 3, r: 4 } }], {
        ...open,
        fogOfWar: true,
      }),
    );
    await act(async () => {});
    expect(load).not.toHaveBeenCalled();
    expect(result()).toBe('');
  },
);
it('denies a visible enemy under fog even with a surviving reference and weapon rows', async () => {
  render(
    board([{ ...token, fogStatus: 'visible' }], {
      ...open,
      fogOfWar: true,
      playerSide: GameSide.Opponent,
    }),
  );
  await act(async () => {});
  expect(load).not.toHaveBeenCalled();
});
it.each(['hidden', 'lastKnown', undefined] as const)(
  'withdraws an already rendered print as soon as fog becomes %s',
  async (fogStatus) => {
    const roster = { ...open, fogOfWar: true };
    const { rerender } = render(
      board([{ ...token, fogStatus: 'visible' }], roster),
    );
    await waitFor(() => expect(result()).toContain('first/shell'));
    rerender(
      board(
        [{ ...token, fogStatus, lastKnownPosition: { q: 1, r: 2 } }],
        roster,
      ),
    );
    expect(result()).toBe('');
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result()).toBe('');
  },
);
it('does not let the result of a delayed load escape after contact is lost', async () => {
  let deliver!: (p: readonly IMechPart[]) => void;
  load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  const { rerender } = render(board([token]));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  rerender(
    board([
      { ...token, fogStatus: 'lastKnown', lastKnownPosition: { q: 0, r: 0 } },
    ]),
  );
  await act(async () => {
    deliver([part]);
  });
  expect(result()).toBe('');
});
it('resolves copies once and independently turns, twists and grounds them without rebuilding on selection', async () => {
  const other = {
    ...token,
    unitId: 'second',
    facing: Facing.Northwest,
    secondaryFacing: Facing.North,
  };
  const roster = {
    ...open,
    units: [unit, { ...unit, id: 'second' }],
    weapons: { ...open.weapons, second: [weapon] },
  };
  const { rerender } = render(board([token, other], roster));
  await waitFor(() =>
    expect(result()).toBe('first/shell/0/0/standing second/shell/5/1/standing'),
  );
  rerender(
    board(
      [
        { ...token, isSelected: true, facing: 0.35 as Facing },
        { ...other, isProne: true },
      ],
      roster,
    ),
  );
  expect(result()).toBe('first/shell/0.35/0/standing second/shell/5/0/prone');
  rerender(board([{ ...token, isDestroyed: true }], roster));
  expect(result()).toBe('first/shell/0/0/wrecked');
  expect(load).toHaveBeenCalledTimes(1);
});
it('withdraws an equipped rendering immediately when the roster changes to an empty design', async () => {
  const { rerender } = render(board([token]));
  await waitFor(() => expect(result()).toContain('shell'));
  load.mockResolvedValueOnce([{ ...part, id: 'empty' }]);
  rerender(board([token], { ...open, weapons: { first: [] } }));
  expect(result()).toBe('');
  await waitFor(() => expect(result()).toContain('empty'));
});
it.each(['online', 'mekstation:miniatures-ready'])(
  'restores only missing, visible miniatures after %s',
  async (eventName) => {
    const second = { ...token, unitId: 'second' };
    const other = { ...token, unitId: 'third' };
    const roster = {
      ...open,
      units: [
        unit,
        { ...unit, id: 'second', unitRef: 'wolverine-wvr-6r' },
        { ...unit, id: 'third', unitRef: 'marauder-mad-3r' },
      ],
    };
    load
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([part])
      .mockResolvedValueOnce(undefined);
    const { rerender } = render(board([token, second, other], roster));
    await waitFor(() => expect(result()).toBe('second/shell/0/0/standing'));
    rerender(board([token, second], roster));
    expect(load).toHaveBeenCalledTimes(3);
    await act(async () => {
      window.dispatchEvent(new Event(eventName));
    });
    await waitFor(() =>
      expect(result()).toBe(
        'first/shell/0/0/standing second/shell/0/0/standing',
      ),
    );
    expect(load).toHaveBeenCalledTimes(4);
    expect(load.mock.calls[3][0].reference).toBe(unit.unitRef);
    await act(async () => {
      window.dispatchEvent(new Event(eventName));
    });
    expect(load).toHaveBeenCalledTimes(4);
  },
);

it('withdraws recorded equipment immediately when only the construction proof is lost', async () => {
  const recorded = {
    ...unit,
    criticalSlotManifest: {
      center_torso: [
        {
          componentType: 'weapon' as const,
          weaponId: weapon.id,
          componentName: weapon.name,
          slotIndex: 9,
          destroyed: false,
        },
      ],
      right_arm: [
        {
          componentType: 'equipment' as const,
          componentName: 'Hatchet',
          slotIndex: 4,
          destroyed: false,
        },
      ],
    },
  };
  const { rerender } = render(board([token], { ...open, units: [recorded] }));
  await waitFor(() => expect(result()).toContain('first/shell'));
  expect(load.mock.calls[0][0].fittings).toHaveLength(1);
  load.mockResolvedValueOnce([{ ...part, id: 'weaponOnly' }]);
  rerender(board([token]));
  expect(result()).toBe('');
  await waitFor(() => expect(result()).toContain('first/weaponOnly'));
  expect(load.mock.calls[1][0].fittings).toBeUndefined();
});
it.each([false, true])(
  'keeps the empty context when a load ends with nothing to draw (queued fallback: %s)',
  async (fallback) => {
    load.mockResolvedValue(undefined);
    if (fallback) {
      load.mockImplementationOnce(async (_request, _signal, unavailable) => {
        unavailable?.();
        window.dispatchEvent(new Event('mekstation:miniatures-ready'));
        return [part];
      });
    }
    const seen: unknown[] = [];
    function Probe() {
      seen.push(useBattleMiniatures());
      return null;
    }
    render(
      <BattleMiniatures roster={open} tokens={[token]}>
        <Probe />
      </BattleMiniatures>,
    );
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(fallback ? 2 : 1);
    // Every piece on the board reads this value, so a new one re-renders them all.
    expect(new Set(seen).size).toBe(1);
  },
);
it('withdraws a fallback when the reload after reconnect ends with nothing to draw', async () => {
  load
    .mockReset()
    .mockImplementationOnce(async (_request, _signal, unavailable) => {
      unavailable?.();
      return [part];
    })
    .mockResolvedValueOnce(undefined);
  render(board([token]));
  await waitFor(() => expect(result()).toContain('first/shell'));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result()).toBe(''));
});
it('does not hold another design hostage to a failed lookup', async () => {
  load.mockRejectedValueOnce(new Error('catalog unavailable'));
  const other = { ...token, unitId: 'second' };
  render(
    board([token, other], {
      ...open,
      units: [unit, { ...unit, id: 'second', unitRef: 'wolverine-wvr-6r' }],
    }),
  );
  await waitFor(() => expect(result()).toBe('second/shell/0/0/standing'));
});

// @spec docs/miniature-weapon-mounts.md
describe('local force paint after model disclosure', () => {
  const paint = { kind: 'custom', armor: '#be0412', trim: '#6ace82' } as const;
  const other = { ...token, unitId: 'second', side: GameSide.Third };
  const design = 'wasp-wsp-3s';
  const roster: IBattleRoster = {
    ...open,
    units: [token, other].map(({ unitId: id, side }) => ({
      id,
      side,
      unitRef: design,
    })),
    weapons: { first: [weapon], second: [weapon] },
  };
  let models: ReturnType<typeof useBattleMiniatures>;
  function Probe() {
    models = useBattleMiniatures();
    return null;
  }
  const draw = (
    tokens: readonly IMechToken[],
    source: IBattleRoster | null,
    watching = false,
  ) => withBattleMiniatures(<Probe />, 'battle', tokens, source, watching);
  const palette = (id: string) => models.get(id)?.palette;

  afterEach(() => {
    cleanup();
    setMiniaturePaint({ kind: 'team' });
    setMountSwitch(false);
    localStorage.clear();
  });

  it('recolors only the local copy of a shared mount without another request', async () => {
    const tokens = [token, other];
    const session = JSON.stringify({ tokens, roster });
    setMountSwitch(true);
    const { rerender } = render(draw(tokens, roster));
    await waitFor(() => expect(models.size).toBe(2));
    const parts = models.get('first')!.parts;
    const request = load.mock.calls[0][0];
    expect(request.appearance).toBe(armMountTrial(design)!.id);
    const bytes = JSON.stringify(request);
    expect(bytes).toBe(
      JSON.stringify({
        reference: design,
        weapons: [weapon],
        appearance: armMountTrial(design)!.id,
      }),
    );
    const team = sculptPalette(token.side, false);
    const third = sculptPalette(other.side, false);
    expect(palette('first')).toBe(team);
    expect(palette('second')).toBe(third);

    act(() => setMiniaturePaint(paint));
    expect(palette('first')).toEqual({
      ...team,
      [MechPartMaterial.Armor]: paint.armor,
      [MechPartMaterial.Trim]: paint.trim,
    });
    expect(palette('second')).toBe(third);
    expect(models.get('second')!.parts).toBe(parts);
    const swapped = { ...roster, playerSide: other.side };
    const selected = [{ ...token, isSelected: true }, other];
    rerender(draw(selected, swapped));
    expect(palette('first')).toBe(team);
    expect(palette('second')?.[MechPartMaterial.Armor]).toBe(paint.armor);
    rerender(draw(selected, swapped, true));
    expect(palette('first')).toBe(team);
    expect(palette('second')).toBe(third);
    rerender(draw([token, { ...other, isDestroyed: true }], swapped));
    expect(palette('second')).toBe(sculptPalette(other.side, true));
    rerender(draw(tokens, roster));
    act(() => setMiniaturePaint({ kind: 'team' }));
    expect(palette('first')).toBe(team);
    expect(models.get('first')!.parts).toBe(parts);
    expect(load).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(request)).toBe(bytes);
    expect(JSON.stringify({ tokens, roster })).toBe(session);
  });

  it('ignores a late model after the viewer loses contact and changes paint', async () => {
    const deliveries = deferModelLoads();
    const { rerender } = render(draw([token], open));
    await waitFor(() => expect(deliveries).toHaveLength(1));
    rerender(draw([{ ...token, fogStatus: 'hidden' }], open));
    act(() => setMiniaturePaint(paint));
    await act(async () => deliveries[0]([part]));
    expect(models.size).toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('uses solo membership even for two units on the same side', async () => {
    setMiniaturePaint(paint);
    render(
      draw([token, { ...other, side: token.side }], {
        ...open,
        units: [unit, { ...unit, id: 'second' }],
        weapons: {},
        solo: { playerIds: new Set(['first']), tonnageByUnit: new Map() },
      }),
    );
    await waitFor(() => expect(models.size).toBe(2));
    expect(palette('first')?.[MechPartMaterial.Armor]).toBe(paint.armor);
    expect(palette('second')).toBe(sculptPalette(token.side, false));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('cannot reveal a revoked model even when its parts remain loaded for a sibling', async () => {
    setMiniaturePaint(paint);
    const own = { ...token, fogStatus: 'visible' as const };
    const { rerender } = render(draw([own, other], roster));
    await waitFor(() => expect(models.size).toBe(2));
    const fog = { ...roster, fogOfWar: true };
    for (const withheld of [
      { ...other, fogStatus: 'visible' as const },
      { ...other, fogStatus: 'hidden' as const },
      {
        ...other,
        fogStatus: 'lastKnown' as const,
        lastKnownPosition: token.position,
      },
    ]) {
      rerender(draw([own, withheld], fog));
      expect([...models.keys()]).toEqual(['first']);
    }
    act(() => setMiniaturePaint({ ...paint, trim: '#ffffff' }));
    expect([...models.keys()]).toEqual(['first']);
    // A projection missing its position must also lose cached geometry.
    const unplaced = { ...other, position: undefined } as unknown as IMechToken;
    rerender(draw([own, unplaced], roster));
    expect([...models.keys()]).toEqual(['first']);
    rerender(draw([own, other], null));
    expect(models.size).toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('the device mount switch', () => {
  const wasp = 'wasp-wsp-3s';
  const mount = armMountTrial(wasp)!.id;
  const base = armMountTrial(wasp)!.mountTrial!.baseId;
  const roster: IBattleRoster = {
    ...open,
    units: [{ ...unit, unitRef: wasp }],
  };
  const requested = () => load.mock.calls.map(([request]) => request);
  const loads = async (times: number) => {
    await waitFor(() => expect(load).toHaveBeenCalledTimes(times));
    await act(async () => {});
  };
  beforeEach(() => {
    localStorage.clear();
    act(() => setMountSwitch(false));
  });
  afterEach(() => {
    // Unmount first, so resetting the switch cannot start another load.
    cleanup();
    act(() => setMountSwitch(false));
    localStorage.clear();
  });

  it.each(['hidden', 'lastKnown', undefined] as const)(
    'never grants a mount to a %s unit',
    async (fogStatus) => {
      act(() => setMountSwitch(true));
      render(
        board([{ ...token, fogStatus, lastKnownPosition: { q: 3, r: 4 } }], {
          ...roster,
          fogOfWar: true,
        }),
      );
      await act(async () => {});
      expect(load).not.toHaveBeenCalled();
      expect(result()).toBe('');
    },
  );

  it('never grants a mount to a visible enemy under fog', async () => {
    act(() => setMountSwitch(true));
    render(
      board([{ ...token, fogStatus: 'visible' }], {
        ...roster,
        fogOfWar: true,
        playerSide: GameSide.Opponent,
      }),
    );
    await act(async () => {});
    expect(load).not.toHaveBeenCalled();
  });

  it('re-keys only the visual request when toggled here or in another tab', async () => {
    const tokens = [token];
    const session = JSON.stringify({ tokens, roster });
    render(board(tokens, roster));
    await loads(1);
    const plain = requested()[0];
    expect(plain).not.toHaveProperty('appearance');
    act(() => setMountSwitch(true));
    await loads(2);
    expect(requested()[1]).toEqual({ ...plain, appearance: mount });
    localStorage.setItem('mekstation.miniatures.mounts.v1', 'off');
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'mekstation.miniatures.mounts.v1' }),
      );
    });
    await loads(3);
    expect(JSON.stringify(requested()[2])).toBe(JSON.stringify(plain));
    localStorage.setItem('mekstation.miniatures.mounts.v1', 'on');
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'mekstation.miniatures.mounts.v1' }),
      );
    });
    await loads(4);
    expect(requested()[3].appearance).toBe(mount);
    expect(JSON.stringify({ tokens, roster })).toBe(session);
  });

  it('lets an explicit gallery choice beat the switch', async () => {
    act(() => setMiniatureChoice(wasp, base));
    act(() => setMountSwitch(true));
    render(board([token], roster));
    await loads(1);
    expect(requested()[0].appearance).toBe(base);
  });

  it('keeps an explicit mount choice with the switch off', async () => {
    act(() => setMiniatureChoice(wasp, mount));
    render(board([token], roster));
    await loads(1);
    expect(requested()[0].appearance).toBe(mount);
  });

  it("reproduces today's requests byte for byte while off", async () => {
    const second = { ...token, unitId: 'second' };
    const third = { ...token, unitId: 'third' };
    const many: IBattleRoster = {
      ...open,
      units: [
        { ...unit, unitRef: wasp },
        { ...unit, id: 'second', unitRef: 'panther-pnt-9r' },
        { ...unit, id: 'third', unitRef: 'atlas-as7-d' },
      ],
      weapons: { first: [weapon], second: [weapon], third: [weapon] },
    };
    const tokens = [token, second, third];
    act(() => setMiniatureChoice(wasp, base));
    const today = displayModels(tokens, many, new Map([[wasp, base]])).map(
      ({ request }) => JSON.stringify(request),
    );
    for (const stored of [null, 'off', 'corrupt']) {
      load.mockClear();
      if (stored === null)
        localStorage.removeItem('mekstation.miniatures.mounts.v1');
      else localStorage.setItem('mekstation.miniatures.mounts.v1', stored);
      const { unmount } = render(board(tokens, many));
      await loads(3);
      expect(requested().map((r) => JSON.stringify(r))).toEqual(today);
      unmount();
    }
  });
});

it('retries an unresolved model when the last arrival races the failed request', async () => {
  load.mockImplementationOnce(async () => {
    window.dispatchEvent(new Event('mekstation:miniatures-ready'));
    throw new Error('not installed yet');
  });
  render(board([token]));
  await waitFor(() => expect(result()).toContain('shell'));
  expect(load).toHaveBeenCalledTimes(2);
});

function deferModelLoads() {
  const resolvers: Array<(value: readonly IMechPart[]) => void> = [];
  load.mockImplementation(
    () =>
      new Promise<readonly IMechPart[]>((resolve) => {
        resolvers.push(resolve);
      }),
  );
  return resolvers;
}

it('batches concurrent model arrivals into one context update once in-flight loads settle', async () => {
  const resolvers = deferModelLoads();
  const sizes: number[] = [];
  function Counted() {
    const models = useBattleMiniatures();
    sizes.push(models.size);
    return <div data-testid="count">{models.size}</div>;
  }
  const second = { ...token, unitId: 'second' };
  const third = { ...token, unitId: 'third' };
  const roster: IBattleRoster = {
    ...open,
    units: [
      unit,
      { ...unit, id: 'second', unitRef: 'jenner-jr7-d' },
      { ...unit, id: 'third', unitRef: 'catapult-cplt-c1' },
    ],
    weapons: { first: [weapon], second: [weapon], third: [weapon] },
  };
  render(
    <BattleMiniatures roster={roster} tokens={[token, second, third]}>
      <Counted />
    </BattleMiniatures>,
  );
  await waitFor(() => expect(resolvers).toHaveLength(3));
  // Resolve one model at a time across separate microtask turns while siblings remain in flight.
  await act(async () => {
    resolvers[0]([part]);
  });
  await act(async () => {
    resolvers[1]([part]);
  });
  expect(screen.getByTestId('count').textContent).toBe('0');
  await act(async () => {
    resolvers[2]([part]);
  });
  expect(screen.getByTestId('count').textContent).toBe('3');
  // Initial empty commit + one batched commit with all three models.
  expect(sizes.filter((n) => n > 0)).toEqual([3]);
});

const secondToken = { ...token, unitId: 'second' };
const twoDesigns: IBattleRoster = {
  ...open,
  units: [unit, { ...unit, id: 'second', unitRef: 'jenner-jr7-d' }],
  weapons: { first: [weapon], second: [weapon] },
};

it('keeps a replacement load active when the cancelled load for the same design settles', async () => {
  jest.useFakeTimers();
  try {
    const resolvers = deferModelLoads();
    const both = () => board([token, secondToken], twoDesigns);
    const { rerender } = render(both());
    await act(async () => {});
    rerender(board([secondToken], twoDesigns));
    expect(load.mock.calls[0][1].aborted).toBe(true);
    rerender(both());
    await act(async () => {});
    expect(resolvers).toHaveLength(3);
    await act(async () => {
      resolvers[0]([{ ...part, id: 'cancelled' }]);
      resolvers[1]([part]);
    });
    expect(result()).toBe('');
    await act(async () => {
      resolvers[2]([{ ...part, id: 'replacement' }]);
    });
    expect(result()).toBe(
      'first/replacement/0/0/standing second/shell/0/0/standing',
    );
  } finally {
    jest.useRealTimers();
  }
});

it('flushes ready models after the bounded wait even if a sibling load stays pending', async () => {
  jest.useFakeTimers();
  try {
    const resolvers = deferModelLoads();
    render(board([token, secondToken], twoDesigns));
    await act(async () => {
      await Promise.resolve();
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[0]([part]);
      await Promise.resolve();
    });
    expect(result()).toBe('');
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(result()).toContain('first/shell');
  } finally {
    jest.useRealTimers();
  }
});
