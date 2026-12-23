/**
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { IMechToken } from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';

import {
  DemoEffectGroup,
  DemoStepKind,
  demoEffectCues,
  demoMeleeLosses,
  demoReviewLabel,
  demoUnitChange,
  followInspectorRow,
  groupStepsByTurn,
  impactLabel,
  keepRowInView,
  stepKind,
} from '../demoInspectorModel';
import { DemoImpact, type IDemoStep, type IDemoUnit } from '../types';

function unit(
  armor: number,
  structure: number,
  heat: number,
  unitId = 'u',
  name = 'Wren',
): IDemoUnit {
  const token: IMechToken = {
    unitId,
    name,
    side: GameSide.Player,
    designation: 'WRN-1',
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    unitType: TokenUnitType.Mech,
  };
  return {
    token,
    armor,
    maxArmor: 50,
    structure,
    maxStructure: 10,
    heat,
    loadout: [],
  };
}

function step(
  id: string,
  turn: number,
  extra: Partial<IDemoStep> = {},
): IDemoStep {
  return {
    id,
    turn,
    phase: GamePhase.WeaponAttack,
    title: id,
    description: '',
    durationMs: 500,
    before: [unit(50, 10, 0)],
    after: [unit(50, 10, 0)],
    ...extra,
  };
}

function shot(id: string, weaponName: string, impact: DemoImpact): IDemoStep {
  return step(id, 1, {
    shot: {
      weaponName,
      impact,
      payload: {
        attackerId: 'u',
        targetId: 'v',
        weaponId: weaponName,
        roll: 7,
        toHitNumber: 7,
        hit: impact !== DemoImpact.Miss,
      },
    },
  });
}

describe('demoInspectorModel', () => {
  it('groups consecutive steps by turn and keeps script indexes', () => {
    const groups = groupStepsByTurn([step('a', 1), step('b', 1), step('c', 2)]);
    expect(groups.map((g) => [g.turn, g.entries.map((e) => e.index)])).toEqual([
      [1, [0, 1]],
      [2, [2]],
    ]);
  });

  it('keeps the first step of each distinct effect and groups damage cues', () => {
    const cues = demoEffectCues([
      shot('s1', 'Pulse Lance', DemoImpact.Armor),
      shot('s2', 'Pulse Lance', DemoImpact.Armor),
      shot('s3', 'Pulse Lance', DemoImpact.Internal),
      step('m1', 1, {
        move: {
          mode: MovementType.Run,
          path: [
            { q: 0, r: 0 },
            { q: 0, r: 1 },
          ],
        },
      }),
      step('note', 1),
    ]);
    expect(cues.map((c) => [c.label, c.group, c.index])).toEqual([
      ['Pulse Lance · Hit', DemoEffectGroup.Shots, 0],
      ['Pulse Lance · Internal hit', DemoEffectGroup.Damage, 2],
      ['Run', DemoEffectGroup.Movement, 3],
    ]);
  });

  it('reports what a step changed for a unit, or nothing', () => {
    const hit = step('h', 1, { after: [unit(41, 7, 3)] });
    expect(demoUnitChange(hit, 'u')).toEqual({
      armor: -9,
      structure: -3,
      heat: 3,
    });
    expect(demoUnitChange(step('n', 1), 'u')).toBeNull();
  });

  it('opens the phone log with context on both sides of the current action', () => {
    const dialog = document.createElement('dialog');
    const list = dialog.appendChild(document.createElement('div'));
    const turn = list.appendChild(document.createElement('div'));
    turn.setAttribute('role', 'group');
    const heading = turn.appendChild(document.createElement('h3'));
    const row = turn.appendChild(document.createElement('button'));
    Object.defineProperty(list, 'clientHeight', { value: 242 });
    list.getBoundingClientRect = () => ({ top: 100, bottom: 342 }) as DOMRect;
    heading.getBoundingClientRect = () => ({ height: 22 }) as DOMRect;
    row.getBoundingClientRect = () => ({ top: 562, bottom: 606 }) as DOMRect;
    const stop = followInspectorRow(list, row);
    expect(list.scrollTop).toBe(352);
    stop?.();
  });

  it('scrolls only the list, below a sticky header inset', () => {
    const list = document.createElement('div');
    const row = document.createElement('div');
    Object.defineProperty(list, 'clientHeight', { value: 200 });
    list.getBoundingClientRect = () => ({ top: 100, bottom: 300 }) as DOMRect;
    list.scrollTop = 50;

    row.getBoundingClientRect = () => ({ top: 110, bottom: 150 }) as DOMRect;
    keepRowInView(list, row, 28);
    expect(list.scrollTop).toBe(32);

    list.scrollTop = 50;
    row.getBoundingClientRect = () => ({ top: 290, bottom: 330 }) as DOMRect;
    keepRowInView(list, row, 28);
    expect(list.scrollTop).toBe(80);

    list.getBoundingClientRect = () => ({ top: 100, bottom: 196 }) as DOMRect;
    row.getBoundingClientRect = () => ({ top: 156, bottom: 196 }) as DOMRect;
    keepRowInView(list, row, 28);
    expect(list.scrollTop).toBe(108);
  });
});

function melee(
  attack: 'punch' | 'charge' | undefined,
  title: string,
): IDemoStep {
  const units = [
    unit(50, 10, 0, 'g', 'Gravel'),
    unit(50, 10, 0, 'w', 'Wicker'),
  ];
  return step(title, 1, {
    phase: GamePhase.PhysicalAttack,
    title,
    actorId: 'g',
    before: units,
    after: units,
    melee: attack
      ? {
          window: 'early',
          attack,
          targetId: 'w',
          damage: 10,
          selfDamage: attack === 'charge' ? 5 : 0,
        }
      : { window: 'early', targetId: 'w' },
  });
}

describe('impact labels', () => {
  it('names a destroyed center torso without calling it an engine explosion', () => {
    expect(impactLabel(DemoImpact.Engine)).toBe('Center torso destroyed');
  });
});

describe('melee and shot review read models', () => {
  it('distinguishes an actual melee attack from a pass', () => {
    expect(stepKind(melee('charge', 'Gravel charges Wicker'))).toBe(
      DemoStepKind.Melee,
    );
    expect(stepKind(melee(undefined, 'Gravel passes'))).toBe(DemoStepKind.Pass);
  });

  it('lists the target loss first and the attacker self-damage second', () => {
    expect(demoMeleeLosses(melee('charge', 'c'))).toEqual([
      { unitId: 'w', name: 'Wicker', amount: 10, self: false },
      { unitId: 'g', name: 'Gravel', amount: 5, self: true },
    ]);
    expect(demoMeleeLosses(melee('punch', 'p'))).toEqual([
      { unitId: 'w', name: 'Wicker', amount: 10, self: false },
    ]);
    expect(demoMeleeLosses(melee(undefined, 'pass'))).toEqual([]);
  });

  it('labels melee cues with each loss and skips passes', () => {
    const cues = demoEffectCues([
      melee(undefined, 'Wicker passes'),
      melee('charge', 'Gravel charges Wicker'),
    ]);
    expect(cues.map((c) => [c.label, c.group, c.index])).toEqual([
      [
        'Gravel charges Wicker · Wicker −10, Gravel −5',
        DemoEffectGroup.Melee,
        1,
      ],
    ]);
  });

  it('names a review frame and which side of the impact it shows', () => {
    const review = step('r', 1, {
      review: {
        before: [unit(50, 10, 0)],
        after: [unit(40, 10, 0)],
        number: 2,
        count: 3,
      },
    });
    expect(demoReviewLabel(review, false)).toBe(
      'Shot review 2 of 3 · before impact',
    );
    expect(demoReviewLabel(review, true)).toBe(
      'Shot review 2 of 3 · after impact',
    );
    expect(demoReviewLabel(step('x', 1), true)).toBeNull();
  });
});
