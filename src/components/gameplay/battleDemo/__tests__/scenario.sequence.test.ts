// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { GamePhase, GameSide, MovementType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { createDemoScenario } from '../scenario';
import { DEMO_TEAM_SIZES, DemoImpact, type IDemoStep } from '../types';

const catalog = guidedBattleCatalog();
const actor = (s: IDemoStep) =>
  s.before.find((u) => u.token.unitId === s.actorId)!;

describe.each(DEMO_TEAM_SIZES)('%i per side walkthrough', (size) => {
  const { steps } = createDemoScenario(size, catalog);
  const turns = [1, 2].map((turn) => steps.filter((s) => s.turn === turn));
  it('rolls each turn and demonstrates both choices, with one activation per unit and phase', () => {
    const choices = new Set<boolean>();
    for (const turn of turns) {
      const roll = turn[0].initiative!;
      expect(roll).toBeDefined();
      const total = (pair: readonly number[]) => pair.reduce((a, b) => a + b);
      expect(roll.winner).toBe(
        total(roll.allied) > total(roll.opposing)
          ? GameSide.Player
          : GameSide.Opponent,
      );
      choices.add(roll.firstMover === roll.winner);
      const movers = turn.filter((s) => s.move);
      const declarations = turn.filter((s) => s.declaration);
      for (const group of [movers, declarations]) {
        expect(group).toHaveLength(size * 2);
        expect(new Set(group.map((s) => s.actorId)).size).toBe(size * 2);
        expect(actor(group[0]).token.side).toBe(roll.firstMover);
        group
          .slice(1)
          .forEach((s, i) =>
            expect(actor(s).token.side).not.toBe(actor(group[i]).token.side),
          );
      }
      expect(declarations.map((s) => s.actorId)).toEqual(
        movers.map((s) => s.actorId),
      );
      expect(turn.findIndex((s) => s.lock === 'movement')).toBe(
        turn.indexOf(movers.at(-1)!) + 1,
      );
    }
    expect(choices).toEqual(new Set([true, false]));
  });
  it('declares first, settles a single volley, then inspects individual shots without mutating it', () => {
    for (const turn of turns) {
      const orders = turn.filter((s) => s.declaration);
      const reviews = turn.filter((s) => s.shot);
      const locks = turn.filter((s) => s.lock === 'shooting');
      expect(locks).toHaveLength(1);
      const [lock] = locks;
      expect(turn.indexOf(orders.at(-1)!)).toBe(turn.indexOf(lock) - 1);
      expect(turn.indexOf(reviews[0])).toBe(turn.indexOf(lock) + 1);
      for (const order of orders) {
        expect(order.before).toEqual(lock.before);
        expect(order.after).toEqual(lock.before);
        expect(order.shot).toBeUndefined();
        expect(order.description).not.toMatch(
          /misses|destroyed|hits|rolls [0-9]/i,
        );
        const shots = reviews.filter((s) => s.actorId === order.actorId);
        expect(order.declaration!.weapons).toEqual(
          shots.map((s) => s.shot!.weaponName),
        );
        expect(
          shots.every(
            (s) => s.shot!.payload.targetId === order.declaration!.targetId,
          ),
        ).toBe(true);
      }
      expect(reviews[0].review!.before).toEqual(lock.before);
      expect(reviews.at(-1)!.review!.after).toEqual(lock.after);
      reviews.forEach((step, i) => {
        expect(step.review?.number).toBe(i + 1);
        expect(step.review?.count).toBe(reviews.length);
        if (i)
          expect(step.review?.before).toEqual(reviews[i - 1].review!.after);
        expect(step.before).toEqual(lock.after);
        expect(step.after).toEqual(lock.after);
      });
    }
    const decisive = turns[1];
    const lock = decisive.find((s) => s.lock === 'shooting')!;
    const lost = lock.after.find((u) => u.token.isDestroyed)!.token.unitId;
    expect(lock.before.every((u) => !u.token.isDestroyed)).toBe(true);
    expect(
      decisive.find((s) => s.actorId === lost && s.declaration),
    ).toBeDefined();
    expect(
      decisive.find(
        (s) => s.actorId === lost && s.shot?.impact === DemoImpact.Armor,
      ),
    ).toBeDefined();
  });
  it('never ends two units on one hex and never walks or runs through an enemy', () => {
    for (const step of steps) {
      const living = step.after
        .filter((u) => !u.token.isDestroyed)
        .map((u) => `${u.token.position.q},${u.token.position.r}`);
      expect(new Set(living).size).toBe(living.length);
      if (!step.move || step.move.mode === MovementType.Jump) continue;
      const mover = actor(step);
      const enemies = step.before.filter(
        (u) => !u.token.isDestroyed && u.token.side !== mover.token.side,
      );
      for (const hex of step.move.path.slice(1))
        expect(
          enemies.some((e) => hexDistance(e.token.position, hex) === 0),
        ).toBe(false);
    }
  });
  it('fires every scripted shot inside the catalog range of its weapon', () => {
    for (const step of steps.filter((s) => s.shot)) {
      const { attackerId, targetId } = step.shot!.payload;
      const where = (id: string) =>
        step.review!.before.find((u) => u.token.unitId === id)!.token.position;
      const range = catalog.find(
        (w) => w.name === step.shot!.weaponName,
      )!.range;
      const distance = hexDistance(where(attackerId), where(targetId));
      expect(distance).toBeGreaterThanOrEqual(1);
      expect(distance).toBeLessThanOrEqual(range.long);
    }
  });
  it('says which numbers are scripted and which rules the lesson leaves out', () => {
    const text = steps.map((s) => s.description).join(' ');
    expect(text).toMatch(/target numbers are scripted/i);
    expect(text).toMatch(/piloting/i);
    expect(text).toMatch(/melee to-hit/i);
    expect(text).toMatch(/displace/i);
  });
  it('offers every eligible pilot a melee activation in the chosen order, including passes', () => {
    const melee = turns[0].filter((s) => s.melee);
    const names = (window: 'early' | 'regular') =>
      melee
        .filter((s) => s.melee?.window === window)
        .map((s) => actor(s).token.name);
    expect(names('early')).toEqual([
      'Bramble',
      'Lantern',
      ...(size >= 2 ? ['Gravel', 'Wicker'] : []),
      ...(size === 4 ? ['Halyard'] : []),
    ]);
    expect(names('regular')).toEqual([
      ...(size === 4 ? ['Sorrel'] : []),
      'Lantern',
      ...(size >= 2 ? ['Wicker'] : []),
    ]);
  });
  it('says a pilot ran into reach only when its own run ended beside the foe', () => {
    for (const step of turns[0].filter((s) => s.melee?.targetId)) {
      if (!/\bran into reach\b/i.test(step.description)) continue;
      const run = turns[0].find((s) => s.move && s.actorId === step.actorId)!;
      const where = (id: string) =>
        run.after.find((u) => u.token.unitId === id)!.token.position;
      expect(run.move!.mode).toBe(MovementType.Run);
      expect(
        hexDistance(where(step.actorId!), where(step.melee!.targetId!)),
      ).toBe(1);
    }
  });
  it('teaches why an adjacent pilot can strike early, pass or fight after review', () => {
    const demonstrated = new Set<string>();
    for (const turn of turns) {
      const attacks = turn.filter((s) => s.melee);
      const early = attacks.filter((s) => s.melee!.window === 'early');
      const late = attacks.filter((s) => s.melee!.window === 'regular');
      expect(early.length).toBeGreaterThan(0);
      expect(late.length).toBeGreaterThan(0);
      const spent = new Set<string>();
      for (const step of early) {
        expect(turn.indexOf(step)).toBeGreaterThan(
          turn.findIndex((s) => s.lock === 'movement'),
        );
        expect(turn.indexOf(step)).toBeLessThan(
          turn.findIndex((s) => s.declaration),
        );
        const attack = step.melee!.attack;
        if (!attack) continue;
        const mode = turn.find((s) => s.move && s.actorId === step.actorId)!
          .move!.mode;
        if (attack === 'charge') expect(mode).toBe(MovementType.Run);
        else if (attack === 'dfa') expect(mode).toBe(MovementType.Jump);
        else expect(step.description).toMatch(/Street Fighter/);
        spent.add(step.actorId!);
      }
      for (const step of late) {
        expect(turn.indexOf(step)).toBeGreaterThan(
          turn.findLastIndex((s) => s.shot),
        );
        expect(turn.indexOf(step)).toBeLessThan(
          turn.findIndex((s) => s.phase === GamePhase.Heat),
        );
        expect(spent.has(step.actorId!)).toBe(false);
      }
      for (const s of attacks) {
        if (!s.melee!.attack) continue;
        demonstrated.add(s.melee!.attack);
        const target = s.before.find(
          (u) => u.token.unitId === s.melee!.targetId,
        )!;
        expect(actor(s).token.isDestroyed || target.token.isDestroyed).toBe(
          false,
        );
        expect(
          hexDistance(actor(s).token.position, target.token.position),
        ).toBe(1);
        expect(
          s.after.find((u) => u.token.unitId === s.melee!.targetId)!.armor,
        ).toBeLessThan(target.armor);
      }
    }
    expect(demonstrated.has('punch')).toBe(true);
    expect(demonstrated.has('kick')).toBe(true);
    if (size >= 2) expect(demonstrated.has('charge')).toBe(true);
    if (size === 4) expect(demonstrated.has('dfa')).toBe(true);
    const deferred = turns[0].find(
      (s) => s.melee?.window === 'early' && s.actorId && !s.melee.attack,
    );
    expect(deferred).toBeDefined();
    expect(
      turns[0].some(
        (s) =>
          s.actorId === deferred!.actorId &&
          s.melee?.window === 'regular' &&
          s.melee.attack,
      ),
    ).toBe(true);
  });
});
