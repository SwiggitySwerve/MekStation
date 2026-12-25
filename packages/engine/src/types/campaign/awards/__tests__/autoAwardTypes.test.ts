import { getAutoGrantableAwards } from '../../../award/AwardCatalog';
import {
  activeAutoAwardConfig,
  AutoAwardCategory,
  createDefaultAutoAwardConfig,
} from '../autoAwardTypes';

describe('AutoAwardCategory', () => {
  it('names only the categories the catalog has awards for', () => {
    const awarded = new Set(
      getAutoGrantableAwards().map((a) => a.autoGrantCriteria!.category),
    );
    expect([...awarded].sort()).toEqual(
      Object.values(AutoAwardCategory).sort(),
    );
  });

  it('turns on by `automaticAwards`, or by the config of a save without it', () => {
    const config = { ...createDefaultAutoAwardConfig(), bestAwardOnly: true };
    const off = { ...config, enableAutoAwards: false };
    expect(activeAutoAwardConfig({})).toBeNull();
    expect(activeAutoAwardConfig({ autoAwardConfig: off })).toBeNull();
    expect(activeAutoAwardConfig({ autoAwardConfig: config })).toBe(config);
    expect(
      activeAutoAwardConfig({
        automaticAwards: false,
        autoAwardConfig: config,
      }),
    ).toBeNull();
    expect(activeAutoAwardConfig({ automaticAwards: true })).toEqual(
      createDefaultAutoAwardConfig(),
    );
  });

  it('should have unique values', () => {
    const values = Object.values(AutoAwardCategory);
    const unique = new Set(values);
    expect(unique.size).toBe(values.length);
  });
});

describe('IAutoAwardConfig', () => {
  it('should be created with all fields via factory', () => {
    const config = createDefaultAutoAwardConfig();
    expect(typeof config.enableAutoAwards).toBe('boolean');
    expect(typeof config.bestAwardOnly).toBe('boolean');
    expect(typeof config.enabledCategories).toBe('object');
    expect(typeof config.enablePosthumous).toBe('boolean');
  });

  it('should default to all categories enabled', () => {
    const config = createDefaultAutoAwardConfig();
    for (const category of Object.values(AutoAwardCategory)) {
      expect(config.enabledCategories[category]).toBe(true);
    }
  });

  it('should default to enableAutoAwards=true', () => {
    const config = createDefaultAutoAwardConfig();
    expect(config.enableAutoAwards).toBe(true);
  });

  it('should default to bestAwardOnly=false', () => {
    const config = createDefaultAutoAwardConfig();
    expect(config.bestAwardOnly).toBe(false);
  });

  it('should default to enablePosthumous=true', () => {
    const config = createDefaultAutoAwardConfig();
    expect(config.enablePosthumous).toBe(true);
  });

  it('should have enabledCategories with one entry per category', () => {
    const config = createDefaultAutoAwardConfig();
    const entries = Object.keys(config.enabledCategories);
    expect(entries).toHaveLength(Object.values(AutoAwardCategory).length);
  });
});
