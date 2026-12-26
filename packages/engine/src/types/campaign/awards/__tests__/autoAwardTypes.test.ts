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
});

describe('IAutoAwardConfig', () => {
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
});
