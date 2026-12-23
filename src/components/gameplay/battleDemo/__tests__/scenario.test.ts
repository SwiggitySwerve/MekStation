import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
/**
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  FiringArc,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  type IHexCoordinate,
} from '@/types/gameplay';
import { resolveWeaponEffect } from '@/utils/effects/weaponEffectMap';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import { getHitLocationTable } from '@/utils/gameplay/hitLocation';

import { createDemoScenario } from '../scenario';
import {
  DEMO_TEAM_SIZES,
  DemoImpact,
  demoFrames,
  type IDemoScenario,
  type IDemoStep,
  type IDemoUnit,
} from '../types';

const catalog = guidedBattleCatalog();
const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const ARCS: Readonly<Record<string, FiringArc>> = {
  front: FiringArc.Front,
  left: FiringArc.Left,
  right: FiringArc.Right,
  rear: FiringArc.Rear,
};

function unitById(units: readonly IDemoUnit[], id: string): IDemoUnit {
  const unit = units.find((u) => u.token.unitId === id);
  if (!unit) throw new Error(`missing unit ${id}`);
  return unit;
}

function shotSteps(scenario: IDemoScenario): IDemoStep[] {
  return scenario.steps.filter((step) => step.shot);
}

function moveSteps(scenario: IDemoScenario): IDemoStep[] {
  return scenario.steps.filter((step) => step.move);
}

describe.each(DEMO_TEAM_SIZES)('Switchback Pass with %i per side', (size) => {
  const scenario = createDemoScenario(size, catalog);
  const opening = scenario.steps[0].before;

  it('fields the requested number of units on each side', () => {
    expect(scenario.teamSize).toBe(size);
    const sides = opening.map((u) => u.token.side);
    expect(sides.filter((s) => s === GameSide.Player)).toHaveLength(size);
    expect(sides.filter((s) => s === GameSide.Opponent)).toHaveLength(size);
    expect(new Set(opening.map((u) => u.token.unitId)).size).toBe(size * 2);
    expect(new Set(opening.map((u) => u.token.name)).size).toBe(size * 2);
  });

  it('leaves damage values in the result chips and out of melee instructions', () => {
    const strikes = scenario.steps.filter((step) => step.melee?.attack);
    expect(strikes.length).toBeGreaterThan(0);
    for (const step of strikes)
      expect(step.description).not.toMatch(/loses \d+ armor/);
  });

  it('chains every frame from the previous result', () => {
    scenario.steps.forEach((step, index) => {
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.description.trim().length).toBeGreaterThan(20);
      // Authored playback beats, independent of rendering time or host speed.
      expect([3000, 3500, 3650, 3900, 4000, 4100, 4500, 4700, 4800]).toContain(
        step.durationMs,
      );
      if (index > 0) {
        expect(step.before).toEqual(scenario.steps[index - 1].after);
        expect(step.turn).toBeGreaterThanOrEqual(
          scenario.steps[index - 1].turn,
        );
      }
    });
    expect(new Set(scenario.steps.map((s) => s.id)).size).toBe(
      scenario.steps.length,
    );
  });

  it('paints a bounded landscape with ridge, woods, creek and road', () => {
    const keys = scenario.terrain.map(
      (t) => `${t.coordinate.q},${t.coordinate.r}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const hex of scenario.terrain) {
      expect(hexDistance(hex.coordinate, ORIGIN)).toBeLessThanOrEqual(
        scenario.radius,
      );
    }
    const types = new Set(
      scenario.terrain.flatMap((t) => t.features.map((f) => f.type)),
    );
    for (const type of [
      TerrainType.LightWoods,
      TerrainType.Water,
      TerrainType.Road,
    ]) {
      expect(types.has(type)).toBe(true);
    }
    expect(scenario.terrain.some((t) => t.elevation >= 2)).toBe(true);
    // The center lane (screen row through the origin) stays open ground.
    const lane = scenario.terrain.filter(
      (t) => Math.abs(2 * t.coordinate.r + t.coordinate.q) <= 1,
    );
    for (const hex of lane) {
      expect(hex.features.every((f) => f.type === TerrainType.Road)).toBe(true);
    }
  });

  it('moves along adjacent in-bounds hexes without overlaps', () => {
    const water = new Set(
      scenario.terrain
        .filter((t) => t.features.some((f) => f.type === TerrainType.Water))
        .map((t) => `${t.coordinate.q},${t.coordinate.r}`),
    );
    for (const step of moveSteps(scenario)) {
      const actorId = step.actorId as string;
      const path = step.move!.path;
      const before = unitById(step.before, actorId).token;
      const after = unitById(step.after, actorId).token;
      expect(step.phase).toBe(GamePhase.Movement);
      expect(path.length).toBeGreaterThanOrEqual(2);
      expect(step.description).toContain(`adds ${step.move!.heat} heat.`);
      expect(hexEquals(path[0], before.position)).toBe(true);
      expect(hexEquals(path[path.length - 1], after.position)).toBe(true);
      const others = step.before
        .filter((u) => u.token.unitId !== actorId)
        .map((u) => u.token.position);
      path.forEach((hex, i) => {
        expect(hexDistance(hex, ORIGIN)).toBeLessThanOrEqual(
          scenario.radius - 1,
        );
        if (i > 0) expect(hexDistance(hex, path[i - 1])).toBe(1);
        const groundOrLanding =
          step.move!.mode !== MovementType.Jump || i === path.length - 1;
        if (groundOrLanding) {
          expect(others.some((o) => hexEquals(o, hex))).toBe(false);
        }
      });
      expect(water.has(`${after.position.q},${after.position.r}`)).toBe(false);
    }
  });

  it('resolves every shot consistently with dice, table and condition', () => {
    for (const step of shotSteps(scenario)) {
      const shot = step.shot!;
      const p = shot.payload;
      expect(step.phase).toBe(GamePhase.WeaponAttack);
      expect(step.actorId).toBe(p.attackerId);
      const frames = demoFrames(step);
      const attackerBefore = unitById(frames.before, p.attackerId);
      const targetBefore = unitById(frames.before, p.targetId);
      const targetAfter = unitById(frames.after, p.targetId);
      expect(attackerBefore.token.isDestroyed).toBe(false);
      expect(targetBefore.token.isDestroyed).toBe(false);
      expect(attackerBefore.token.side).not.toBe(targetBefore.token.side);
      expect(attackerBefore.loadout).toContain(shot.weaponName);
      expect(resolveWeaponEffect(p).category).toBe(p.visualCategory);
      const rolls = p.rolls ?? [];
      expect(p.roll).toBe(rolls[0] + rolls[1]);
      expect(p.hit).toBe(p.roll >= p.toHitNumber);
      expect(step.description).toContain(`${p.toHitNumber}`);
      expect(step.description).toContain(`${p.roll}`);
      if (!p.hit) {
        expect(shot.impact).toBe(DemoImpact.Miss);
        expect(shot.applied).toBeUndefined();
        expect(targetAfter).toEqual(targetBefore);
        continue;
      }
      const locationRoll = rolls[rolls.length - 2] + rolls[rolls.length - 1];
      const table = getHitLocationTable(ARCS[p.attackerArc as string]);
      expect(p.location).toBe(table[locationRoll]);
      const damage = p.damage as number;
      expect(step.description).toContain(`${damage} damage`);
      if (p.projectileCount) {
        expect(step.description).toContain(
          `${p.hitProjectiles} of ${p.projectileCount} missiles hit`,
        );
      }
      const armorLoss = targetBefore.armor - targetAfter.armor;
      const structureLoss = targetBefore.structure - targetAfter.structure;
      expect(shot.applied).toEqual({
        location: p.location,
        armor: armorLoss,
        internal: structureLoss,
      });
      expect(armorLoss).toBeGreaterThanOrEqual(0);
      expect(structureLoss).toBeGreaterThanOrEqual(0);
      if (shot.impact === DemoImpact.Armor) {
        expect(armorLoss).toBe(damage);
        expect(structureLoss).toBe(0);
        expect(targetAfter.token.isDestroyed).toBe(false);
      } else if (shot.impact === DemoImpact.Internal) {
        expect(armorLoss + structureLoss).toBe(damage);
        expect(step.description).toContain(
          `${structureLoss} to internal structure`,
        );
        if (armorLoss)
          expect(step.description).toContain(`${armorLoss} to armor`);
        else expect(step.description).not.toMatch(/0 to armor|0 damage strips/);
        expect(structureLoss).toBeGreaterThan(0);
        expect(targetAfter.token.isDestroyed).toBe(false);
      } else {
        expect(shot.impact).toBe(DemoImpact.Engine);
        expect(p.location).toBe('center_torso');
        expect(step.description).toContain(
          `last ${structureLoss} points of center torso structure`,
        );
        expect(step.description).toContain(
          `Center torso destroyed. ${targetAfter.token.name} is out of the battle.`,
        );
        // A destroyed center torso is not an engine explosion check.
        expect(step.description).not.toMatch(/engine/i);
        expect(step.description).toMatch(/illustrat/i);
        expect(step.title).toBe(`${targetAfter.token.name} destroyed`);
        expect(structureLoss).toBeGreaterThan(0);
        expect(targetAfter.token.isDestroyed).toBe(true);
      }
    }
  });

  it('changes only the acting units between frames', () => {
    for (const step of scenario.steps) {
      const touched = new Set<string>();
      if (step.actorId) touched.add(step.actorId);
      if (step.shot) touched.add(step.shot.payload.targetId);
      if (step.melee?.attack && step.melee.targetId)
        touched.add(step.melee.targetId);
      if (step.lock === 'shooting')
        for (const review of scenario.steps) {
          if (review.turn === step.turn && review.shot)
            touched.add(review.shot.payload.targetId);
        }
      for (const before of step.before) {
        const after = unitById(step.after, before.token.unitId);
        if (step.phase === GamePhase.Heat) {
          expect(after.token).toEqual(before.token);
          expect(after.heat).toBeGreaterThanOrEqual(0);
        } else if (!touched.has(before.token.unitId)) {
          expect(after).toEqual(before);
        } else if (step.shot) {
          expect(after.heat).toBe(before.heat);
        }
      }
    }
  });

  it('cools down in the heat phase after heat builds up', () => {
    const heatSteps = scenario.steps.filter((s) => s.phase === GamePhase.Heat);
    expect(heatSteps.length).toBeGreaterThanOrEqual(1);
    expect(heatSteps.some((s) => s.after.some((u) => u.heat > 0))).toBe(true);
    for (const step of heatSteps) {
      expect(step.heat?.length).toBeGreaterThan(0);
      for (const row of step.heat!) {
        expect(row.start).toBe(unitById(step.before, row.id).heat);
        expect(row.end).toBe(unitById(step.after, row.id).heat);
        expect(row.end).toBe(row.start + row.generated - row.cooled);
        expect(row.cooled).toBeGreaterThanOrEqual(0);
        expect(row.generated).toBeGreaterThan(0);
      }
      expect(step.description).not.toMatch(/sheds|ending at/);
    }
  });

  it('ends with the opposing center torso destroyed and a result', () => {
    const shots = shotSteps(scenario);
    const finalShot = shots[shots.length - 1];
    expect(finalShot.shot!.impact).toBe(DemoImpact.Engine);
    const last = scenario.steps[scenario.steps.length - 1];
    expect(last.phase).toBe(GamePhase.End);
    const destroyed = last.after.filter((u) => u.token.isDestroyed);
    expect(destroyed).toHaveLength(1);
    expect(destroyed[0].token.side).toBe(GameSide.Opponent);
    expect(last.description).not.toMatch(/engine/i);
    const destroyedAt = scenario.steps.indexOf(finalShot);
    for (const step of scenario.steps.slice(destroyedAt + 1)) {
      expect(step.actorId).not.toBe(destroyed[0].token.unitId);
    }
  });

  it('reruns identically without ambient randomness', () => {
    const spy = jest.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('ambient randomness');
    });
    try {
      expect(createDemoScenario(size, catalog)).toEqual(scenario);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('default 1v1 teaching sequence', () => {
  const scenario = createDemoScenario(1, catalog);
  const shots = shotSteps(scenario).map((s) => s.shot!);

  it('shows every weapon family, impact tier and movement mode', () => {
    expect(new Set(shots.map((s) => s.payload.visualCategory))).toEqual(
      new Set(['laser', 'ballistic', 'missile', 'energy']),
    );
    expect(shots.map((s) => s.payload.visualSubtype)).toEqual(
      expect.arrayContaining(['ppc']),
    );
    expect(shots.some((s) => s.payload.visualSubtype?.startsWith('ac-'))).toBe(
      true,
    );
    const missile = shots.find((s) => s.payload.visualCategory === 'missile');
    expect(missile?.payload.projectileCount).toBeGreaterThan(1);
    expect(new Set(shots.map((s) => s.impact))).toEqual(
      new Set([
        DemoImpact.Miss,
        DemoImpact.Armor,
        DemoImpact.Internal,
        DemoImpact.Engine,
      ]),
    );
    const modes = new Set(moveSteps(scenario).map((s) => s.move!.mode));
    expect(modes.has(MovementType.Jump)).toBe(true);
    expect(modes.has(MovementType.Walk) || modes.has(MovementType.Run)).toBe(
      true,
    );
  });

  it('opens on initiative and reaches a second round', () => {
    expect(scenario.steps[0].phase).toBe(GamePhase.Initiative);
    expect(scenario.steps[0].actorId).toBeUndefined();
    expect(new Set(scenario.steps.map((s) => s.turn))).toEqual(new Set([1, 2]));
    expect(
      scenario.steps.filter((s) => s.phase === GamePhase.Initiative),
    ).toHaveLength(2);
  });

  it('escalates one target from armor to internal to a destroyed center torso', () => {
    const hits = shots.filter((s) => s.impact !== DemoImpact.Miss);
    const engine = hits.find((s) => s.impact === DemoImpact.Engine)!;
    const onVictim = hits
      .filter((s) => s.payload.targetId === engine.payload.targetId)
      .map((s) => s.impact);
    expect(onVictim).toEqual([
      DemoImpact.Armor,
      DemoImpact.Internal,
      DemoImpact.Engine,
    ]);
  });

  it('scripts a 106.2-second two-turn lesson at 1x', () => {
    const total = scenario.steps.reduce((sum, s) => sum + s.durationMs, 0);
    expect(total).toBe(106_200);
  });
});

describe('expanded casts', () => {
  it.each([2, 4] as const)(
    '%i per side gives every unit real action',
    (size) => {
      const scenario = createDemoScenario(size, catalog);
      const actors = new Set(
        scenario.steps.flatMap((s) => (s.actorId ? [s.actorId] : [])),
      );
      for (const unit of scenario.steps[0].before) {
        expect(actors.has(unit.token.unitId)).toBe(true);
      }
      const shooters = new Set(
        shotSteps(scenario).map((s) => s.shot!.payload.attackerId),
      );
      expect(shooters.size).toBe(size * 2);
      const friendlyHurt = scenario.steps[scenario.steps.length - 1].after.some(
        (u) => u.token.side === GameSide.Player && u.structure < u.maxStructure,
      );
      expect(friendlyHurt).toBe(true);
    },
  );
});

it('carries the cluster result into the visual cue for every scripted salvo', () => {
  const scenario = createDemoScenario(4, catalog);
  const shots = scenario.steps.flatMap((step) =>
    step.shot?.payload.projectileCount ? [step.shot] : [],
  );
  expect(shots.length).toBeGreaterThan(1);
  for (const shot of shots) {
    const entry = catalog.find((value) => value.name === shot.weaponName)!;
    expect(shot.payload.hitProjectiles).toBe(
      shot.payload.damage! / entry.damage,
    );
    expect(shot.payload.hitProjectiles).toBeLessThan(
      shot.payload.projectileCount!,
    );
  }
});
