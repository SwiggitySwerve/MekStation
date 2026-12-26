import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { Facing, GamePhase, GameSide, TokenUnitType } from '@/types/gameplay';

import type {
  IDemoPlayback,
  IDemoScenario,
  IDemoStep,
  IDemoUnit,
} from '../types';

import { DemoEffectPicker, DemoTimelinePanel } from '../DemoInspector.timeline';
import { demoStage } from '../DemoPhaseRail';
import { createDemoScenario } from '../scenario';

function unit(unitId: string, name: string, side: GameSide): IDemoUnit {
  const token: IMechToken = {
    unitId,
    name,
    side,
    designation: unitId,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    unitType: TokenUnitType.Mech,
  };
  return {
    token,
    armor: 50,
    maxArmor: 50,
    structure: 10,
    maxStructure: 10,
    heat: 0,
    loadout: [],
  };
}

const units = [
  unit('g', 'Gravel', GameSide.Player),
  unit('w', 'Wicker', GameSide.Opponent),
];

function melee(id: string, title: string, attack?: 'charge'): IDemoStep {
  return {
    id,
    turn: 1,
    phase: GamePhase.PhysicalAttack,
    title,
    description: '',
    durationMs: 1000,
    actorId: 'g',
    before: units,
    after: units,
    melee: attack
      ? { window: 'early', attack, targetId: 'w', damage: 10, selfDamage: 5 }
      : { window: 'early', targetId: 'w' },
  };
}

const scenario: IDemoScenario = {
  teamSize: 1,
  radius: 3,
  terrain: [],
  steps: [
    melee('pass', 'Wicker passes'),
    melee('charge', 'Gravel charges Wicker', 'charge'),
  ],
};

function playback(playStep = jest.fn()): IDemoPlayback {
  return {
    clock: { subscribe: () => () => undefined, getSnapshot: () => 0 },
    index: 0,
    playing: false,
    speed: 1,
    loop: false,
    pauseAtStepEnd: false,
    ended: false,
    reducedMotion: false,
    toggle: jest.fn(),
    setLoop: jest.fn(),
    setPauseAtStepEnd: jest.fn(),
    setSpeed: jest.fn(),
    playStep,
    seek: jest.fn(),
    restart: jest.fn(),
  };
}

describe('the guided battle timeline', () => {
  it('names every weapon beside the targeting icon and again on its individual shot', () => {
    const lesson = createDemoScenario(4, guidedBattleCatalog());
    const play = jest.fn();
    render(
      <DemoTimelinePanel scenario={lesson} playback={playback(play)} visible />,
    );
    const rows = screen.getAllByRole('button');
    const declared: string[] = [];
    const fired: string[] = [];
    lesson.steps.forEach((step, index) => {
      const weapons =
        step.declaration?.weapons ?? (step.shot ? [step.shot.weaponName] : []);
      if (!weapons.length) return;
      const row = rows[index];
      const lines = row.querySelectorAll('[data-log-line]');
      expect(lines).toHaveLength(weapons.length);
      weapons.forEach((name, n) => {
        const line = lines[n];
        const cells = line.querySelectorAll('[data-log-weapon]');
        expect(cells).toHaveLength(1);
        const cell = cells[0];
        expect(cell).toBeVisible();
        expect(line.lastElementChild).toBe(cell);
        expect(cell).toHaveAttribute('title', name);
        expect(row).toHaveAccessibleName(expect.stringContaining(name));
        expect(row.title).toContain(name);
        if (weapons.length > 1) {
          expect(
            line.querySelector('[data-step-kind="declare"]'),
          ).toBeInTheDocument();
          expect(line).toHaveTextContent(/Lantern\s*Bramble/);
          fireEvent.click(cell);
          expect(play).toHaveBeenLastCalledWith(index);
        }
        (step.declaration ? declared : fired).push(cell.textContent!);
      });
    });
    expect(play).toHaveBeenCalledTimes(2);
    expect(declared).toEqual([
      'AC/5',
      'PPC',
      'AC/20',
      'ML',
      'LL',
      'LRM-15',
      'MG',
      'AC/10',
      'ML',
      'PPC',
      'LRM-10',
      'ML',
      'AC/20',
      'LL',
      'SRM-4',
      'AC/10',
      'SL',
    ]);
    expect(fired).toEqual([
      'PPC',
      'AC/5',
      'ML',
      'AC/20',
      'LRM-15',
      'AC/10',
      'LL',
      'MG',
      'LRM-10',
      'AC/20',
      'ML',
      'SRM-4',
      'AC/10',
      'LL',
      'SL',
      'ML',
      'PPC',
    ]);
  });

  it('keeps the short initiative and distance cells in sync with the spoken lesson', () => {
    const lesson = createDemoScenario(4, guidedBattleCatalog());
    render(
      <DemoTimelinePanel scenario={lesson} playback={playback()} visible />,
    );
    const rows = screen.getAllByRole('button');
    for (const [spoken, compact] of [
      ['Allies defer · 9–6', /Allies\s*Defer\s*9–6/],
      ['Allies go first · 8–5', /Allies\s*Lead\s*8–5/],
      ['Halyard jumps 1 hex', /Halyard\s*Jump\s*1 hex$/],
      ['Bramble walks 3 hexes', /Bramble\s*Walk\s*3 hexes$/],
    ] as const) {
      const index = lesson.steps.findIndex((step) => step.title === spoken);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(rows[index]).toHaveAccessibleName(expect.stringContaining(spoken));
      expect(rows[index]).toHaveTextContent(compact);
    }
  });

  it('distinguishes actions by shape and retains the full title and phase on every row', () => {
    const lesson = createDemoScenario(4, guidedBattleCatalog());
    render(
      <DemoTimelinePanel scenario={lesson} playback={playback()} visible />,
    );
    const shapes = new Map<string, string>();
    const rows = screen.getAllByRole('button');
    expect(rows).toHaveLength(lesson.steps.length);
    lesson.steps.forEach((step, index) => {
      const row = rows[index];
      const phase = demoStage(step);
      expect(row).toHaveAccessibleName(expect.stringContaining(step.title));
      expect(row).toHaveAccessibleName(expect.stringContaining(phase));
      expect(row.title).toContain(phase);
      expect(row.title).toContain(step.title);
      const glyph = row.querySelector('svg[data-step-kind]');
      expect(glyph).toHaveAttribute('aria-hidden', 'true');
      expect(glyph).toHaveAttribute('width', '24');
      expect(glyph?.previousElementSibling).not.toBeNull();
      expect(glyph?.nextElementSibling).not.toBeNull();
      const kind = glyph!.getAttribute('data-step-kind')!;
      shapes.set(kind, glyph!.innerHTML);
      if (step.move) {
        expect(kind).toBe(step.move.mode);
        expect(glyph?.previousElementSibling).toHaveTextContent(
          step.before.find((u) => u.token.unitId === step.actorId)!.token.name,
        );
        expect(glyph?.nextElementSibling).toHaveTextContent(/Walk|Run|Jump/);
        expect(row).toHaveTextContent(
          String(step.move.path.length - 1) + ' hex',
        );
        expect(row).not.toHaveTextContent(/walks|runs|jumps/);
      }
      if (step.lock) expect(kind).toBe('lock');
      if (step.declaration) expect(kind).toBe('declare');
      if (step.shot)
        expect(kind).toBe(
          step.shot.payload.hit
            ? step.shot.impact === 'armor'
              ? 'hit'
              : step.shot.impact
            : 'miss',
        );
    });
    expect([...shapes.keys()]).toEqual(
      expect.arrayContaining([
        'initiative',
        'walk',
        'run',
        'jump',
        'lock',
        'melee',
        'pass',
        'declare',
        'hit',
        'miss',
        'heat',
        'result',
      ]),
    );
    expect(new Set(shapes.values()).size).toBe(shapes.size);
  });

  it('marks an actual melee attack with its own compact icon, unlike a pass', () => {
    render(
      <DemoTimelinePanel scenario={scenario} playback={playback()} visible />,
    );
    const attack = screen.getByRole('button', {
      name: /Gravel charges Wicker/,
    });
    const pass = screen.getByRole('button', { name: /Wicker passes/ });
    expect(
      attack.querySelector('[data-step-kind="melee"]'),
    ).toBeInTheDocument();
    const swords = attack.querySelector('[data-icon-name="swords"]');
    expect(swords?.previousElementSibling).toHaveTextContent('Gravel');
    expect(swords?.nextElementSibling).toHaveTextContent('Wicker');
    expect(attack).toHaveTextContent('Charge');
    expect(
      attack.querySelector('[data-log-line] [data-icon-name="charge"]'),
    ).toBeInTheDocument();
    expect(attack).not.toHaveTextContent('charges');
    expect(pass.querySelector('[data-step-kind="melee"]')).toBeNull();
    expect(attack).toHaveAccessibleName(
      expect.stringContaining('Melee Attack'),
    );
  });

  it('offers a melee jump cue that names both losses and plays that step', () => {
    const play = playback();
    render(<DemoEffectPicker scenario={scenario} playback={play} />);
    const picker = screen.getByRole('combobox', { name: 'Jump to Effect' });
    const group = within(picker).getByRole('group', { name: 'Melee' });
    expect(
      within(group)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Gravel charges Wicker · Wicker −10, Gravel −5']);
    fireEvent.change(picker, { target: { value: 'charge' } });
    expect(play.playStep).toHaveBeenCalledWith(1);
  });
});
