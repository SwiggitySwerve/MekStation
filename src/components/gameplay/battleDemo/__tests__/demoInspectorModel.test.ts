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
  demoActionHeading,
  demoEffectCues,
  demoVolleyResult,
  demoUnitChange,
  followInspectorRow,
  keepRowInView,
} from '../demoInspectorModel';
import { DemoImpact, type IDemoStep, type IDemoUnit } from '../types';

function unit(armor: number, structure: number, heat: number): IDemoUnit {
  const token: IMechToken = {
    unitId: 'u',
    name: 'Wren',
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
  it('keeps lock results out of the heading until the action has settled', () => {
    const lock = step('Lock Shooting', 1, { lock: 'shooting' });
    expect(demoActionHeading(lock, false)).toBe('Lock Shooting');
    expect(demoActionHeading(lock, true)).toBe('Simultaneous Volley');
    expect(
      demoActionHeading(step('Lock Movement', 1, { lock: 'movement' }), true),
    ).toBe('Movement Locked');
    expect(
      demoVolleyResult([
        shot('a', 'PPC', DemoImpact.Armor).shot!,
        shot('b', 'PPC', DemoImpact.Miss).shot!,
      ]),
    ).toBe('1/2 Hit');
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

  it('fits a selected unit and its loadout into two rows below the inspector toolbar', () => {
    const dialog = document.createElement('dialog');
    dialog.dataset.demoInspector = '';
    const list = dialog.appendChild(document.createElement('div'));
    const team = list.appendChild(document.createElement('div'));
    team.setAttribute('role', 'group');
    const heading = team.appendChild(document.createElement('h3'));
    const row = team.appendChild(document.createElement('button'));
    Object.defineProperty(list, 'clientHeight', { value: 88 });
    list.getBoundingClientRect = () => new DOMRect(0, 44, 320, 88);
    heading.getBoundingClientRect = () => new DOMRect(0, 176, 320, 44);
    row.getBoundingClientRect = () => new DOMRect(0, 220, 320, 88);
    const stop = followInspectorRow(list, row);
    expect(list.scrollTop).toBe(176);
    stop?.();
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
