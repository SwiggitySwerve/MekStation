/**
 * A generated board stored with an encounter: it keeps its hexes and origin,
 * and a stored board that cannot be read is reported and never fought as open
 * ground.
 */
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IUpdateEncounterInput,
} from '@/types/encounter';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';
import { MINEFIELD_CHOICES } from '@/utils/gameplay/minefields/minefieldSetting';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';
import { logger } from '@/utils/logger';

import {
  getEncounterRepository,
  resetEncounterRepository,
} from '../EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '../EncounterService';
import { linkHostedEncounter } from '../HostedEncounterLink';

const { board, origin } = savedValley();
const reset = () => {
  resetEncounterService();
  resetEncounterRepository();
  resetSQLiteService();
};
beforeEach(() => {
  reset();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(reset);

const db = () => getSQLiteService().getDatabase();
const repository = () => getEncounterRepository();
function newEncounter(): string {
  const { id } = repository().createEncounter({ name: 'Valley' });
  return id!;
}
function update(id: string, mapConfig: IUpdateEncounterInput['mapConfig']) {
  expect(repository().updateEncounter(id, { mapConfig })).toMatchObject({
    success: true,
  });
}
const mapOf = (id: string) => repository().getEncounterById(id)!.mapConfig;
const storedText = (id: string) =>
  db()
    .prepare('SELECT map_config_json FROM encounters WHERE id=?')
    .pluck()
    .get(id) as string;
const write = (id: string, mapConfig: object) =>
  db()
    .prepare('UPDATE encounters SET map_config_json=? WHERE id=?')
    .run(JSON.stringify(mapConfig), id);

/** An encounter whose stored board this app cannot read. */
function unreadable() {
  const id = newEncounter();
  update(id, { board, origin });
  const stored = JSON.parse(storedText(id));
  write(id, { ...stored, board: { ...stored.board, later: true } });
  return { id, stored: JSON.parse(storedText(id)) };
}
const REFUSAL =
  "This version of MekStation cannot read this encounter's map. Choose another terrain or load another board.";

describe('a generated board', () => {
  it('is stored and copied with equal hexes and origin', () => {
    const id = newEncounter();
    update(id, { board, origin });
    expect(mapOf(id)).toMatchObject({ radius: 17, board, origin });
    const copy = getEncounterService().cloneEncounter(id, 'Copy');
    expect(copy.success).toBe(true);
    expect(mapOf(copy.id!)).toMatchObject({ radius: 17, board, origin });
    // Another setting leaves both.
    update(id, { minefields: MINEFIELD_CHOICES[0].setting });
    expect(mapOf(id)).toMatchObject({ board, origin });
  });

  it('keeps the planet it was chosen on, also in a copy, until told there is none', () => {
    const place = { system: 'tharkad', date: '3025-01-01' };
    const id = newEncounter();
    update(id, { board, origin, place });
    const copy = getEncounterService().cloneEncounter(id, 'Copy');
    for (const each of [id, copy.id!]) expect(mapOf(each).place).toEqual(place);
    update(id, { board, origin, place: null });
    expect(mapOf(id)).not.toHaveProperty('place');
  });

  it('loses the old origin with a new board, and both with null or a new terrain', () => {
    const id = newEncounter();
    const other = { ...board, name: 'Ridge', hexes: [] };
    update(id, { board, origin });
    update(id, { board: other });
    expect(mapOf(id).board).toEqual(other);
    expect(mapOf(id)).not.toHaveProperty('origin');
    for (const cleared of [
      { board: null },
      { board: null, origin: null },
      { terrain: TerrainPreset.Urban },
    ]) {
      update(id, { terrain: TerrainPreset.Clear, board, origin });
      update(id, cleared);
      expect(mapOf(id)).not.toHaveProperty('board');
      expect(mapOf(id)).not.toHaveProperty('origin');
    }
  });

  it('stores no origin without a board, or for other hexes', () => {
    const id = newEncounter();
    update(id, { origin });
    expect(mapOf(id)).not.toHaveProperty('origin');
    update(id, { board: { ...board, hexes: [] }, origin });
    expect(mapOf(id)).not.toHaveProperty('origin');
  });

  it('drops an origin it cannot read and keeps the board', () => {
    const id = newEncounter();
    update(id, { board, origin });
    write(id, { ...JSON.parse(storedText(id)), origin: 'nonsense' });
    expect(mapOf(id).board).toEqual(board);
    expect(mapOf(id)).not.toHaveProperty('origin');
    expect(mapOf(id)).not.toHaveProperty('boardError');
  });
});

describe('a stored board that cannot be read', () => {
  it('is reported while the encounter still opens and lists', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const { id } = unreadable();
    expect(mapOf(id).boardError).toBe(REFUSAL);
    expect(mapOf(id).board).toBeUndefined();
    const [listed] = getEncounterService().getAllEncounters();
    expect(listed!.mapConfig.boardError).toBe(REFUSAL);
    // The technical reason is for the log, not the player.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"later"'));
    warn.mockRestore();
  });

  it('keeps its text when another setting changes, and never stores the report', () => {
    const { id, stored } = unreadable();
    update(id, {
      ...mapOf(id),
      radius: 5,
      minefields: MINEFIELD_CHOICES[0].setting,
    });
    const after = JSON.parse(storedText(id));
    expect(JSON.stringify(after.board)).toBe(JSON.stringify(stored.board));
    expect(after.origin).toEqual(stored.origin);
    expect(after.radius).toBe(17);
    expect(after.minefields).toEqual(MINEFIELD_CHOICES[0].setting);
    expect(after).not.toHaveProperty('boardError');
  });

  it.each([{ terrain: TerrainPreset.Urban }, { board: null }])(
    'is cleared by %j',
    (cleared) => {
      const { id } = unreadable();
      update(id, cleared);
      expect(mapOf(id)).not.toHaveProperty('boardError');
      expect(storedText(id)).not.toContain('"board');
      expect(storedText(id)).not.toContain('"origin');
    },
  );

  it('is refused by a copy, the server launch and a hosted link', async () => {
    const { id } = unreadable();
    expect(getEncounterService().cloneEncounter(id, 'Copy')).toMatchObject({
      success: false,
      error: REFUSAL,
    });
    expect(getEncounterService().getAllEncounters()).toHaveLength(1);

    jest.spyOn(getEncounterService(), 'validateEncounter').mockReturnValue({
      valid: true,
      errors: [],
      warnings: [],
    });
    await expect(
      getEncounterService().launchEncounter(id),
    ).resolves.toMatchObject({
      success: false,
      error: REFUSAL,
    });

    const open = newEncounter();
    const linked = linkHostedEncounter(
      db(),
      {
        encounterId: id,
        matchId: 'coop-match-1',
        campaignId: 'campaign-1',
        sessionId: 'session-1',
        missionId: 'mission-1',
        contractId: 'contract-1',
        scenarioId: 'scenario-1',
        requestFingerprint: 'fingerprint-1',
      },
      // A match on open ground, which is what the settings without the board give.
      {
        active: true,
        config: coopMissionMatchConfig(repository().getEncounterById(open)!),
      },
    );
    expect(linked).toMatchObject({
      kind: 'refused',
      error: REFUSAL,
    });
  });
});

it('reads and rewrites an encounter saved before origins exactly as it was', () => {
  const id = newEncounter();
  const open = {
    radius: 17,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  };
  for (const saved of [open, { ...open, board: { ...board, name: 'Ridge' } }]) {
    write(id, saved);
    const text = storedText(id);
    expect(JSON.stringify(mapOf(id))).toBe(text);
    update(id, {});
    expect(storedText(id)).toBe(text);
  }
});

it('sends no origin in the settings of a hosted match', () => {
  const id = newEncounter();
  update(id, { board, origin });
  const settings = coopMissionMatchConfig({
    mapConfig: mapOf(id),
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
  });
  expect(settings.board).toEqual(board);
  expect(JSON.stringify(settings)).not.toContain('origin');
  expect(JSON.stringify(settings)).not.toContain('hexesHash');
  expect(repository().getEncounterById(id)!.status).toBe(EncounterStatus.Draft);
});

describe.each([
  ['long', { radius: 19, halfWidth: 11 }],
  ['wide', { radius: 10, halfWidth: 20 }],
  ['great long', { radius: 23, halfWidth: 16 }],
  ['great wide', { radius: 12, halfWidth: 30 }],
])('a %s map', (_shape, size) => {
  const rectangle = { ...board, ...size, hexes: [] };

  it('is refused by an encounter', () => {
    const id = newEncounter();
    expect(
      getEncounterService().updateEncounter(id, {
        mapConfig: { board: rectangle },
      }),
    ).toEqual({ success: false, error: SANDBOX_ONLY });
    expect(mapOf(id)).not.toHaveProperty('board');
  });

  it('is refused by an encounter as a size without a board', () => {
    const id = newEncounter();
    const before = storedText(id);
    expect(
      getEncounterService().updateEncounter(id, { mapConfig: size }),
    ).toEqual({
      success: false,
      error: SANDBOX_ONLY,
    });
    expect(storedText(id)).toBe(before);
  });

  it('is never fought as open ground when one is stored', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const id = newEncounter();
    write(id, { ...mapOf(id), board: rectangle });
    expect(mapOf(id).board).toBeUndefined();
    expect(mapOf(id).boardError).toBe(REFUSAL);
    warn.mockRestore();
  });

  it('leaves a hexagon on offer when it is taken away', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const hexagon = { 19: 17, 10: 8, 23: 17, 12: 12 }[size.radius];
    for (const change of [
      { board: null },
      { terrain: TerrainPreset.Urban },
      { ...mapOf(newEncounter()), radius: size.radius, board: null },
    ]) {
      const id = newEncounter();
      write(id, { ...mapOf(id), radius: size.radius, board: rectangle });
      update(id, change);
      expect(mapOf(id)).not.toHaveProperty('board');
      expect(mapOf(id).radius).toBe(hexagon);
    }
    warn.mockRestore();
  });
});
