import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.node';

import { armMountTrial, weaponMounts } from '../catalog';
import {
  effectiveChoices,
  resetWeaponShapes,
  setMiniatureChoice,
  setMiniaturePaint,
  setMountSwitch,
  setWeaponShape,
  useEffectiveMiniatureChoices,
  useMiniatureChoices,
  useMiniaturePaint,
  useMountSwitch,
  useWeaponShapes,
} from '../preferences';

const switchKey = 'mekstation.miniatures.mounts.v1';
const wasp = 'wasp-wsp-3s';
const mount = armMountTrial(wasp)!.id;
const base = armMountTrial(wasp)!.mountTrial!.baseId;

function fromOtherTab(key: string | null, value?: string) {
  if (key && value !== undefined) localStorage.setItem(key, value);
  if (key === null) localStorage.clear();
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
}

beforeEach(() => {
  localStorage.clear();
  act(() => setMountSwitch(false));
  localStorage.clear();
});

describe('the device mount switch', () => {
  it('is off until this device turns it on', () => {
    const { result } = renderHook(() => useMountSwitch());
    expect(result.current).toBe(false);
    act(() => setMountSwitch(true));
    expect(result.current).toBe(true);
    expect(localStorage.getItem(switchKey)).toBe('on');
    act(() => setMountSwitch(false));
    expect(result.current).toBe(false);
  });

  it.each(['true', '1', 'ON', '{"on":true}', '"on"', '', 'off'])(
    'reads the stored value %j as off',
    (raw) => {
      localStorage.setItem(switchKey, raw);
      const { result } = renderHook(() => useMountSwitch());
      expect(result.current).toBe(false);
    },
  );

  it('follows another tab, including a cleared storage area', () => {
    const { result } = renderHook(() => useMountSwitch());
    fromOtherTab(switchKey, 'on');
    expect(result.current).toBe(true);
    fromOtherTab('mekstation.miniatures.v1', '{}');
    expect(result.current).toBe(true);
    fromOtherTab(null);
    expect(result.current).toBe(false);
  });

  it('keeps working in memory when storage is unavailable', () => {
    const { result } = renderHook(() => useMountSwitch());
    const set = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota');
      });
    const get = jest
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('denied');
      });
    try {
      act(() => setMountSwitch(true));
      expect(result.current).toBe(true);
    } finally {
      set.mockRestore();
      get.mockRestore();
    }
  });

  it('keeps what this tab wrote when storage writes but cannot be read', () => {
    const { result } = renderHook(() => ({
      on: useMountSwitch(),
      choices: useEffectiveMiniatureChoices(),
    }));
    const get = jest
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('denied');
      });
    try {
      act(() => setMountSwitch(true));
      expect(result.current.on).toBe(true);
      expect(result.current.choices.get(wasp)).toBe(mount);
      act(() => setMiniatureChoice(wasp, base));
      expect(result.current.choices.get(wasp)).toBe(base);
      act(() => setMountSwitch(false));
      expect(result.current.on).toBe(false);
    } finally {
      get.mockRestore();
    }
    // Readable storage is the source of truth again after the next write.
    act(() => setMiniatureChoice(wasp, ''));
    expect(result.current.choices.get(wasp)).toBeUndefined();
    fromOtherTab(switchKey, 'on');
    expect(result.current.on).toBe(true);
  });

  it('is stored apart from per-design choices', () => {
    act(() => setMountSwitch(true));
    act(() => setMiniatureChoice(wasp, base));
    expect(
      JSON.parse(localStorage.getItem('mekstation.miniatures.v1')!),
    ).toEqual({ [wasp]: base });
    expect(localStorage.getItem(switchKey)).toBe('on');
  });
});

describe('effective choices', () => {
  it('returns the raw choices unchanged while the switch is off', () => {
    const raw = new Map([[wasp, base]]);
    expect(effectiveChoices(raw, false)).toBe(raw);
    const none = new Map<string, string>();
    expect(effectiveChoices(none, false)).toBe(none);
  });

  it('adds every approved mount for a design without a choice', () => {
    const out = effectiveChoices(new Map(), true);
    expect(out.size).toBe(weaponMounts().size);
    for (const [designId, asset] of weaponMounts())
      expect(out.get(designId)).toBe(asset.id);
  });

  it('ignores and drops legacy fitted choices from storage (falling back to Automatic)', () => {
    localStorage.setItem(
      'mekstation.miniatures.v1',
      JSON.stringify({ [wasp]: 'fitted' }),
    );
    const { result } = renderHook(() => useMiniatureChoices());
    expect(result.current.get(wasp)).toBeUndefined();
    act(() => setMiniatureChoice(wasp, 'fitted'));
    expect(result.current.get(wasp)).toBeUndefined();
  });

  it('never overrides an explicit gallery print choice', () => {
    const out = effectiveChoices(new Map([[wasp, base]]), true);
    expect(out.get(wasp)).toBe(base);
  });

  it('keeps an explicit mount choice with the switch off', () => {
    expect(effectiveChoices(new Map([[wasp, mount]]), false).get(wasp)).toBe(
      mount,
    );
  });

  it('follows the switch and explicit choices together in the hook', () => {
    const { result } = renderHook(() => useEffectiveMiniatureChoices());
    expect(result.current.get(wasp)).toBeUndefined();
    act(() => setMountSwitch(true));
    expect(result.current.get(wasp)).toBe(mount);
    act(() => setMiniatureChoice(wasp, base));
    expect(result.current.get(wasp)).toBe(base);
    act(() => setMountSwitch(false));
    expect(result.current.get(wasp)).toBe(base);
    act(() => setMiniatureChoice(wasp, ''));
    expect(result.current.get(wasp)).toBeUndefined();
  });
});

describe('force paint', () => {
  const key = 'mekstation.miniatures.paint.v1';
  const team = { kind: 'team' } as const;
  const house = { kind: 'faction', code: 'FS' } as const;
  const custom = { kind: 'custom', armor: '#abcd01', trim: '#fefe00' } as const;

  it('renders the team choice on the server even when the browser has a preset', () => {
    localStorage.setItem(key, JSON.stringify(house));
    function Probe() {
      return useMiniaturePaint().kind;
    }
    expect(renderToString(createElement(Probe))).toBe('team');
    expect(renderHook(useMiniaturePaint).result.current).toEqual(house);
  });

  it('saves only the paint, normalizes colors and resets independently of models and mounts', () => {
    act(() => setMiniatureChoice(wasp, base));
    act(() => setMountSwitch(true));
    const { result, rerender, unmount } = renderHook(useMiniaturePaint);
    expect(result.current).toEqual(team);
    act(() => setMiniaturePaint({ ...custom, armor: '#AbCd01' }));
    expect(result.current).toEqual(custom);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(custom);
    const saved = result.current;
    rerender();
    expect(result.current).toBe(saved);
    unmount();
    const restored = renderHook(useMiniaturePaint);
    expect(restored.result.current).toEqual(custom);
    act(() => setMiniaturePaint(house));
    expect(restored.result.current).toEqual(house);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(house);
    act(() => setMiniaturePaint(team));
    expect(restored.result.current).toEqual(team);
    expect(localStorage.getItem(switchKey)).toBe('on');
    expect(
      JSON.parse(localStorage.getItem('mekstation.miniatures.v1')!),
    ).toEqual({ [wasp]: base });
  });

  it.each([
    '{',
    'null',
    '[]',
    '"team"',
    '{"kind":"unknown"}',
    '{"kind":"faction","code":"__proto__"}',
    '{"kind":"custom","armor":"#11223a"}',
    '{"kind":"custom","armor":"#123","trim":"#ffffff"}',
    '{"kind":"custom","armor":"#123456","trim":"#ffffff00"}',
    '{"kind":"custom","armor":"#123456","trim":["#ffffff"]}',
  ])('defaults to team colors for invalid storage %s', (raw) => {
    localStorage.setItem(key, raw);
    expect(renderHook(useMiniaturePaint).result.current).toEqual(team);
  });

  it('rejects unsupported codes and non-hex writes and discards unrelated fields', () => {
    const { result } = renderHook(useMiniaturePaint);
    const extra = { ...custom, unitId: 'private' };
    act(() => setMiniaturePaint(extra));
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(custom);
    for (const invalid of [
      { ...custom, armor: 'red' },
      { ...house, code: 'bogus' },
    ]) {
      act(() => setMiniaturePaint(house));
      act(() => setMiniaturePaint(invalid));
      expect(result.current).toEqual(team);
      expect(JSON.parse(localStorage.getItem(key)!)).toEqual(team);
    }
  });

  it('keeps temporary paint when writes fail and follows other tabs including clear', () => {
    const { result } = renderHook(useMiniaturePaint);
    const set = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota');
      });
    try {
      act(() => setMiniaturePaint(custom));
      expect(result.current).toEqual(custom);
    } finally {
      set.mockRestore();
    }
    fromOtherTab(switchKey, 'on');
    expect(result.current).toEqual(custom);
    fromOtherTab(key, JSON.stringify(house));
    expect(result.current).toEqual(house);
    fromOtherTab(null);
    expect(result.current).toEqual(team);
  });
});

/** @spec docs/miniature-weapon-mounts.md */
describe('weapon shapes', () => {
  const key = 'mekstation.miniatures.weapons.v1';
  const [design, other] = ['marauder-mad-3r', 'archer-arc-2r'];
  const stored = () => JSON.parse(localStorage.getItem(key)!);
  const shown = (result: { current: ReadonlyMap<string, unknown> }) =>
    Object.fromEntries(result.current);

  it('keeps one shape per point of a design and clears it again', () => {
    const { result } = renderHook(() => useWeaponShapes());
    expect(shown(result)).toEqual({});
    act(() => setWeaponShape(design, 'left-arm-1', 'ppc-fluted-gauntlet'));
    act(() => setWeaponShape(design, 'left-arm-2', 'laser-chin-collar'));
    act(() => setWeaponShape(other, 'left-arm-1', 'laser-chin-collar'));
    const all = {
      [design]: {
        'left-arm-1': 'ppc-fluted-gauntlet',
        'left-arm-2': 'laser-chin-collar',
      },
      [other]: { 'left-arm-1': 'laser-chin-collar' },
    };
    expect(shown(result)).toEqual(all);
    expect(stored()).toEqual(all);
    act(() => setWeaponShape(other, 'left-arm-1', ''));
    act(() => setWeaponShape(design, 'left-arm-2', ''));
    expect(stored()).toEqual({
      [design]: { 'left-arm-1': 'ppc-fluted-gauntlet' },
    });
    act(() => resetWeaponShapes(design));
    expect(shown(result)).toEqual({});
  });

  it.each(['{', 'null', '[]', '"x"', '7'])('reads %s as no choice', (raw) => {
    localStorage.setItem(key, raw);
    expect(shown(renderHook(() => useWeaponShapes()).result)).toEqual({});
    act(() => setWeaponShape(design, 'a', 'b'));
    expect(stored()).toEqual({ [design]: { a: 'b' } });
    act(() => resetWeaponShapes(design));
  });

  it('keeps the sound choices of a damaged record', () => {
    localStorage.setItem(
      key,
      JSON.stringify({
        [design]: { a: 'b', c: 7, d: null, e: '' },
        [other]: ['x'],
        third: 'y',
        fourth: {},
      }),
    );
    const { result } = renderHook(() => useWeaponShapes());
    expect(shown(result)).toEqual({ [design]: { a: 'b' } });
  });
});
