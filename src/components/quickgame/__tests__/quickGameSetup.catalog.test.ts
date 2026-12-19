import { readFileSync } from 'node:fs';
import path from 'node:path';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine, InteractiveSession } from '@/engine/GameEngine';
import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { GameSide, type IGameSession, type IGameUnit } from '@/types/gameplay';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  buildQuickGameDemoUnit,
  DEMO_UNITS,
  loadQuickGameStockDesign,
} from '../quickGameSetup.helpers';

describe('Quick Play catalog identity and recovery', () => {
  beforeEach(() => {
    resetCanonicalUnitService();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const file = path.join(
        process.cwd(),
        'public',
        decodeURIComponent(url.pathname),
      );
      const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
      return { ok: true, status: 200, json: async () => data } as Response;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it.each(DEMO_UNITS)(
    '$name resolves through the real canonical catalog with live calculateUnitBV',
    async (unit) => {
      const definition = await getCanonicalUnitService().getById(
        unit.sourceUnitId,
      );
      expect(definition).not.toBeNull();
      expect(unit.bv).toBe(calculateUnitBV(definition));

      const adapted = await adaptUnit(unit.sourceUnitId, {
        side: GameSide.Player,
      });
      expect(adapted).not.toBeNull();
      expect(adapted?.weapons.length).toBeGreaterThan(0);
      expect(adapted?.walkMP).toBeGreaterThan(0);
    },
  );

  /** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
  it('loads non-starter stock units through the canonical combat adapter without carrying their cosmetics', async () => {
    const id = 'argus-ags-6f';
    const request = await loadQuickGameStockDesign(id);
    const definition = await getCanonicalUnitService().getById(id, {
      family: 'battlemechs',
      strict: true,
    });
    const adapted = await adaptUnit(id);
    expect(request).toEqual({
      sourceUnitId: id,
      chassis: 'Argus',
      variant: 'AGS-6F',
      name: 'Argus AGS-6F',
      tonnage: 60,
      gunnery: 4,
      piloting: 5,
      bv: calculateUnitBV(definition),
      maxArmor: adapted?.armor,
      maxStructure: adapted?.structure,
    });
    await expect(
      loadQuickGameStockDesign('vehicles:argus-ags-6f'),
    ).rejects.toThrow();
    await expect(loadQuickGameStockDesign('missing-model')).rejects.toThrow();
  });

  it('derives Marauder MAD-3R (1363) and Hunchback HBK-4G (1041) live rather than stale placeholders', () => {
    const byId = new Map(DEMO_UNITS.map((unit) => [unit.sourceUnitId, unit]));
    expect(byId.get('marauder-mad-3r')?.bv).toBe(1363);
    expect(byId.get('hunchback-hbk-4g')?.bv).toBe(1041);
    expect(byId.get('atlas-as7-d')?.bv).toBe(1897);
    expect(byId.get('wolverine-wvr-6r')?.bv).toBe(1101);
    expect(byId.get('locust-lct-1v')?.bv).toBe(432);
    expect(byId.get('shadow-hawk-shd-2h')?.bv).toBe(1064);
  });

  it('refuses to build a demo unit with missing BV facts rather than making it free', () => {
    expect(() =>
      buildQuickGameDemoUnit(
        {
          id: 'broken-demo',
          chassis: 'Broken',
          model: 'BRK-1',
          tonnage: 50,
        },
        { maxArmor: {}, maxStructure: {} },
      ),
    ).toThrow(/BV|unitType/i);
  });

  it('preserves the Locust combat capabilities after serialized session recovery', async () => {
    const locust = DEMO_UNITS.find((unit) => unit.variant === 'LCT-1V');
    if (!locust) throw new Error('Locust demo unit is missing');
    const adapted = await adaptUnit(locust.sourceUnitId, {
      side: GameSide.Player,
    });
    if (!adapted) throw new Error('Locust demo identity does not resolve');
    const id = 'player-locust-instance';
    const gameUnit: IGameUnit = {
      id,
      name: locust.name,
      unitRef: locust.sourceUnitId,
      side: GameSide.Player,
      pilotRef: 'regular-pilot',
      gunnery: 4,
      piloting: 5,
    };
    const live = new GameEngine({
      seed: 42,
      turnLimit: 0,
    }).createInteractiveSession([{ ...adapted, id }], [], [gameUnit]);
    const serialized = JSON.parse(
      JSON.stringify(live.getSession()),
    ) as IGameSession;
    const recovered = await InteractiveSession.fromSessionAsync(serialized);

    expect(recovered.getState().units[id].armor).toEqual(
      live.getState().units[id].armor,
    );
    expect(
      Object.values(recovered.getState().units[id].armor).some(
        (armor) => armor > 0,
      ),
    ).toBe(true);
    expect(recovered.getState().units[id].structure).toEqual(
      live.getState().units[id].structure,
    );
    expect(recovered.getUnitWeapons(id)).toEqual(live.getUnitWeapons(id));
    expect(recovered.getUnitWeapons(id).length).toBeGreaterThan(0);
    expect(recovered.getMovementCapability(id)).toEqual(
      live.getMovementCapability(id),
    );
    expect(recovered.getMovementCapability(id)).toMatchObject({
      walkMP: 8,
      runMP: 12,
      jumpMP: 0,
    });
  });
});
