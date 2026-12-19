/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { act, renderHook } from '@testing-library/react';

import { armMountTrial, weaponMounts } from '../catalog';
import {
  effectiveChoices,
  setMiniatureChoice,
  setMountSwitch,
  useEffectiveMiniatureChoices,
  useMiniatureChoices,
  useMountSwitch,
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
