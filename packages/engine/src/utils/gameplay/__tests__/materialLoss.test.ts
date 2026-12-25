import { pilot, readCatalogUnit } from '@/engine/__tests__/catalogBattle';
/**
 * Whole automatic battles between catalog units: what the report says a unit
 * lost is what its record sheet lost, and every recorded point of damage was
 * absorbed, carried on or excess.
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import {
  GameEventType,
  GameSide,
  type IDamageAppliedPayload,
  type IGameSession,
} from '@/types/gameplay';
import {
  projectKillCredits,
  projectUnitPerformances,
} from '@/utils/gameplay/combatStatistics';
import { deriveState } from '@/utils/gameplay/gameState';
import { projectMaterialLosses } from '@/utils/gameplay/materialLoss';

const MECHS = [
  'battlemechs/2-star-league/standard/Atlas AS7-D',
  'battlemechs/3-succession-wars/standard/Marauder MAD-3R',
  'battlemechs/1-age-of-war/standard/Locust LCT-1V',
  'battlemechs/2-star-league/standard/Hunchback HBK-4G',
];

function fight(
  seed: number,
  files: readonly string[],
  wrecked = false,
): IGameSession {
  const units = files.map((file, index) => {
    const side = index % 2 ? GameSide.Opponent : GameSide.Player;
    const unit = adaptUnitFromData(readCatalogUnit(file), { side });
    if (!unit) throw new Error(`Unit did not load: ${file}`);
    const id = `${side}-${index}`;
    // One point of structure and no armor: the first hits destroy the unit.
    const left = (values: Readonly<Record<string, number>>, value: number) =>
      Object.fromEntries(Object.keys(values).map((key) => [key, value]));
    return wrecked && side === GameSide.Opponent
      ? {
          ...unit,
          id,
          armor: left(unit.armor, 0),
          structure: left(unit.structure, 1),
        }
      : { ...unit, id };
  });
  const of = (side: GameSide) => units.filter((unit) => unit.side === side);
  return new GameEngine({
    seed,
    turnLimit: 14,
    mapRadius: 6,
    sequencedTurns: true,
  }).runToCompletion(
    of(GameSide.Player),
    of(GameSide.Opponent),
    units.map(({ id, side }) => pilot(id, side)),
  );
}

/** Points on the sheet, with each torso's one structure pool counted once. */
function points(session: IGameSession, unitId: string, opening: boolean) {
  const { units } = opening
    ? deriveState(session.id, session.events.slice(0, 1))
    : session.currentState;
  const { armor, structure } = units[unitId];
  const sum = (values: Readonly<Record<string, number>>) =>
    Object.values(values).reduce((total, value) => total + value, 0);
  return {
    armor: sum(armor),
    structure: sum(
      Object.fromEntries(
        Object.entries(structure).filter(([key]) => !key.endsWith('_rear')),
      ),
    ),
  };
}

const battles = [
  ...[11, 12, 13].map((seed) => fight(seed, MECHS)),
  fight(14, MECHS, true),
];

describe('what a unit lost in a whole battle', () => {
  it('fights battles that wreck units, so the checks below mean something', () => {
    const kills = battles.flatMap(({ events }) => projectKillCredits(events));
    expect(kills.some(({ killerId }) => killerId !== undefined)).toBe(true);
  });

  it('matches the opening and final record sheets', () => {
    for (const session of battles) {
      const losses = projectMaterialLosses(session.events);
      for (const { id } of session.units) {
        const before = points(session, id, true);
        const after = points(session, id, false);
        expect(losses.get(id)).toMatchObject({
          armorLost: before.armor - after.armor,
          structureLost: before.structure - after.structure,
        });
      }
    }
  });

  it('accounts for every point of damage taken', () => {
    for (const session of battles) {
      const losses = projectMaterialLosses(session.events);
      const performances = projectUnitPerformances(session.events);
      for (const { id } of session.units) {
        const loss = losses.get(id);
        if (!loss) throw new Error(`No loss for ${id}`);
        expect(loss.armorLost + loss.structureLost + loss.excessDamage).toBe(
          (performances.get(id)?.damageReceived ?? 0) + loss.tornOff,
        );
      }
    }
  });

  it('never reports more damage than the events recorded', () => {
    for (const { events } of battles) {
      const recorded = events
        .filter((event) => event.type === GameEventType.DamageApplied)
        .reduce(
          (sum, event) => sum + (event.payload as IDamageAppliedPayload).damage,
          0,
        );
      const counted = Array.from(projectUnitPerformances(events).values());
      const taken = counted.reduce((sum, row) => sum + row.damageReceived, 0);
      expect(taken).toBeGreaterThan(0);
      expect(taken).toBeLessThanOrEqual(recorded);
    }
  });
});

describe('an older or partial log', () => {
  it('has no figures for units whose opening condition was never recorded', () => {
    const { events } = battles[0];
    const withoutOpening = events.filter(
      ({ type }) => type !== GameEventType.GameCreated,
    );
    expect(projectMaterialLosses(withoutOpening).size).toBe(0);
    expect(projectMaterialLosses([]).size).toBe(0);
  });
});
