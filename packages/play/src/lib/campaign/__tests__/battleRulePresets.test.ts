/**
 * @spec openspec/specs/campaign-presets/spec.md
 */
import {
  BATTLE_RULE_PRESETS_STORAGE_KEY,
  deleteBattleRulePreset,
  parseBattleRulePreset,
  readBattleRulePresets,
  saveBattleRulePreset,
  type IBattleRulePresetStorage,
} from '@/lib/campaign/battleRulePresets';

class MemoryStorage implements IBattleRulePresetStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const draft = (overrides: Record<string, unknown> = {}) =>
  ({ baseId: 'mekstation', baseVersion: 1, overrides }) as const;

function stored(storage: MemoryStorage): unknown {
  const raw = storage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

describe('battle rule presets', () => {
  it('starts empty and writable when nothing is stored', () => {
    const storage = new MemoryStorage();
    expect(readBattleRulePresets(storage)).toEqual({
      presets: [],
      invalidCount: 0,
      writable: true,
    });
  });

  it('saves a named, versioned template with sparse validated overrides', () => {
    const storage = new MemoryStorage();
    const result = saveBattleRulePreset(
      '  No wound penalty  ',
      draft({ rangedPenaltyPerWound: 0, hullDownCover: 'replace' }),
      storage,
    );
    expect(result.ok).toBe(true);
    expect(stored(storage)).toEqual({
      formatVersion: 1,
      presets: [
        {
          formatVersion: 1,
          name: 'No wound penalty',
          baseId: 'mekstation',
          baseVersion: 1,
          // An explicit zero is a value; a default-equal choice is dropped.
          overrides: { rangedPenaltyPerWound: 0 },
        },
      ],
    });
    expect(readBattleRulePresets(storage).presets).toEqual([
      {
        formatVersion: 1,
        name: 'No wound penalty',
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    ]);
  });

  it('never stores a campaign revision, recorded values or other settings', () => {
    const storage = new MemoryStorage();
    const withRevision = {
      ...draft({ hullDownCover: 'stack' }),
      revision: 12,
      startingFunds: 5,
    };
    expect(saveBattleRulePreset('Stack', withRevision, storage).ok).toBe(true);
    const preset = (stored(storage) as { presets: Record<string, unknown>[] })
      .presets[0];
    expect(Object.keys(preset).sort()).toEqual([
      'baseId',
      'baseVersion',
      'formatVersion',
      'name',
      'overrides',
    ]);
  });

  it.each([
    ['', 'Enter a preset name'],
    ['   ', 'Enter a preset name'],
    ['x'.repeat(61), 'Use 60 characters or fewer'],
    ['bad\u0007name', 'Remove control characters'],
  ])('rejects the name %j', (name, message) => {
    const storage = new MemoryStorage();
    const result = saveBattleRulePreset(name, draft(), storage);
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining(message),
    });
    expect(stored(storage)).toBeNull();
  });

  it('rejects a duplicate name ignoring case and surrounding space', () => {
    const storage = new MemoryStorage();
    saveBattleRulePreset('Night ops', draft(), storage);
    const result = saveBattleRulePreset(' night OPS ', draft(), storage);
    expect(result).toEqual({
      ok: false,
      error: 'A preset named “Night ops” already exists',
    });
    expect(readBattleRulePresets(storage).presets).toHaveLength(1);
  });

  it.each([
    ['a string posing as a number', { rangedPenaltyPerWound: '0' }],
    ['a fractional value', { rangedPenaltyPerWound: 0.5 }],
    ['an unknown key', { pilotSkill: 3 }],
    ['an unlisted choice', { hullDownCover: 'legacy-open' }],
  ])('refuses to save a draft with %s', (_label, overrides) => {
    const storage = new MemoryStorage();
    const result = saveBattleRulePreset('Bad', draft(overrides), storage);
    expect(result).toEqual({
      ok: false,
      error: 'Correct the battle rules before saving a preset',
    });
    expect(stored(storage)).toBeNull();
  });

  it('deletes a preset by name and leaves the others', () => {
    const storage = new MemoryStorage();
    saveBattleRulePreset('A', draft(), storage);
    saveBattleRulePreset('B', draft({ hullDownCover: 'stack' }), storage);
    const result = deleteBattleRulePreset('a', storage);
    expect(result.ok).toBe(true);
    expect(readBattleRulePresets(storage).presets.map((p) => p.name)).toEqual([
      'B',
    ]);
    expect(deleteBattleRulePreset('missing', storage)).toEqual({
      ok: false,
      error: 'Preset “missing” was not found',
    });
  });

  it('reports malformed entries, keeps valid ones and preserves the raw data on write', () => {
    const storage = new MemoryStorage();
    const malformed = [
      {
        formatVersion: 1,
        name: 'Bad value',
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: '0' },
      },
      {
        formatVersion: 2,
        name: 'Future',
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: {},
      },
      {
        formatVersion: 1,
        name: 'Funds',
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: {},
        startingFunds: 9,
      },
      {
        formatVersion: 1,
        name: 'Version',
        baseId: 'mekstation',
        baseVersion: 2,
        overrides: {},
      },
      'not an object',
    ];
    storage.setItem(
      BATTLE_RULE_PRESETS_STORAGE_KEY,
      JSON.stringify({
        formatVersion: 1,
        presets: [
          ...malformed,
          {
            formatVersion: 1,
            name: 'Good',
            baseId: 'mekstation',
            baseVersion: 1,
            overrides: { hullDownCover: 'stack' },
          },
        ],
      }),
    );
    const collection = readBattleRulePresets(storage);
    expect(collection.presets.map((p) => p.name)).toEqual(['Good']);
    expect(collection.invalidCount).toBe(5);
    expect(collection.writable).toBe(true);

    expect(saveBattleRulePreset('New', draft(), storage).ok).toBe(true);
    const after = stored(storage) as { presets: unknown[] };
    expect(after.presets.slice(0, 5)).toEqual(malformed);
    expect(after.presets).toHaveLength(7);
  });

  it.each([
    ['unparseable JSON', '{not json'],
    ['a non-object container', '[1,2]'],
    ['a container without a list', '{"formatVersion":1}'],
  ])('refuses writes over %s and leaves it unchanged', (_label, raw) => {
    const storage = new MemoryStorage();
    storage.setItem(BATTLE_RULE_PRESETS_STORAGE_KEY, raw);
    const collection = readBattleRulePresets(storage);
    expect(collection).toMatchObject({ presets: [], writable: false });
    expect(collection.error).toMatch(/could not be read/);
    expect(saveBattleRulePreset('A', draft(), storage)).toEqual({
      ok: false,
      error: collection.error,
    });
    expect(storage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY)).toBe(raw);
  });

  it('refuses to downgrade a newer collection format', () => {
    const storage = new MemoryStorage();
    const raw = JSON.stringify({ formatVersion: 2, presets: [] });
    storage.setItem(BATTLE_RULE_PRESETS_STORAGE_KEY, raw);
    const collection = readBattleRulePresets(storage);
    expect(collection.writable).toBe(false);
    expect(collection.error).toMatch(/newer version/);
    expect(saveBattleRulePreset('A', draft(), storage).ok).toBe(false);
    expect(storage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY)).toBe(raw);
  });

  it('reports unavailable storage instead of throwing', () => {
    const broken: IBattleRulePresetStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const collection = readBattleRulePresets(broken);
    expect(collection).toMatchObject({ presets: [], writable: false });
    expect(collection.error).toMatch(/storage is unavailable/);
    expect(saveBattleRulePreset('A', draft(), broken).ok).toBe(false);
    expect(readBattleRulePresets(null).writable).toBe(false);
  });

  it('reports a failed write without claiming success', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new Error('quota');
    };
    expect(saveBattleRulePreset('A', draft(), storage)).toEqual({
      ok: false,
      error: expect.stringMatching(/could not be saved/),
    });
  });

  it('parses one template strictly and returns a copy', () => {
    const input = {
      formatVersion: 1,
      name: 'Copy',
      baseId: 'mekstation',
      baseVersion: 1,
      overrides: { rangedPenaltyPerWound: 0 },
    };
    const parsed = parseBattleRulePreset(input);
    expect(parsed).toEqual({ ok: true, preset: input });
    if (parsed.ok) expect(parsed.preset.overrides).not.toBe(input.overrides);
    expect(parseBattleRulePreset({ ...input, name: 7 }).ok).toBe(false);
    expect(parseBattleRulePreset(null).ok).toBe(false);
  });
});
