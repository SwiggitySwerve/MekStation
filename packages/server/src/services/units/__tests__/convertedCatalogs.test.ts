import fs from 'node:fs';
import path from 'node:path';

import { CanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

it('keeps the strict all-family library usable with converted catalogs', async () => {
  const fetch = jest.spyOn(global, 'fetch').mockImplementation(
    jest.fn().mockImplementation(async (url: string) => {
      const file = path.join(
        process.cwd(),
        'public',
        new URL(url, 'http://localhost').pathname,
      );
      return fs.existsSync(file)
        ? {
            ok: true,
            json: async () => JSON.parse(fs.readFileSync(file, 'utf8')),
          }
        : { ok: false, status: 404 };
    }),
  );
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  try {
    const browser = await new CanonicalUnitService().getIndex({
      family: 'all',
      strict: true,
    });
    const node = new NodeCanonicalUnitService().getIndexSync({
      family: 'all',
      strict: true,
    });
    expect(browser).toEqual(node);
    expect(browser.find((unit) => unit.id === 'atlas-as7-d')).toBeDefined();
    const battleArmor = browser.filter((unit) => unit.family === 'battlearmor');
    expect(battleArmor).toHaveLength(1188);
    expect(
      battleArmor.every((unit) => unit.unitType === UnitType.BATTLE_ARMOR),
    ).toBe(true);
    const protomechs = browser.filter((unit) => unit.family === 'protomechs');
    expect(protomechs).toHaveLength(86);
    expect(
      protomechs.every((unit) => unit.unitType === UnitType.PROTOMECH),
    ).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    warn.mockRestore();
  }
});
