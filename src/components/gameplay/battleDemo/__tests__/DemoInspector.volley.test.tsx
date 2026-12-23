/**
 * Units panel volley summary: one replay button per settled shot, and no
 * outcome leaks before the shooting lock shows its result.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';

import { DemoInspector } from '../DemoInspector';
import { createDemoScenario } from '../scenario';
import {
  DEMO_TEAM_SIZES,
  demoResultProgress,
  type IDemoClock,
  type IDemoPlayback,
  type IDemoScenario,
  type IDemoShot,
  type IDemoStep,
} from '../types';

const catalog = guidedBattleCatalog();
const OUTCOME = /\b(hit|hits|miss|missed|misses)\b/i;

function fakeClock(initial: number): IDemoClock & {
  readonly set: (next: number) => void;
} {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => value,
    set(next) {
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

function playback(index: number, clock: IDemoClock): IDemoPlayback {
  return {
    clock,
    index,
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
    playStep: jest.fn(),
    seek: jest.fn(),
    restart: jest.fn(),
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unitName(step: IDemoStep, unitId: string): string {
  const unit = step.before.find((u) => u.token.unitId === unitId);
  if (!unit) throw new Error(`missing unit ${unitId} on ${step.id}`);
  return unit.token.name;
}

/** The scripted review step that replays this one shot from the volley. */
function reviewIndex(
  scenario: IDemoScenario,
  shot: IDemoShot,
  turn: number,
  number: number,
): number {
  const index = scenario.steps.findIndex(
    (s) =>
      s.turn === turn &&
      s.review?.number === number &&
      s.shot?.payload.attackerId === shot.payload.attackerId &&
      s.shot?.payload.targetId === shot.payload.targetId &&
      s.shot?.payload.weaponId === shot.payload.weaponId,
  );
  expect(index).toBeGreaterThan(-1);
  return index;
}

function renderUnits(scenario: IDemoScenario, play: IDemoPlayback) {
  render(
    <DemoInspector
      scenario={scenario}
      playback={play}
      selectedId={null}
      onSelect={jest.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Units' }));
  return screen.getByRole('tabpanel', { name: 'Units' });
}

describe.each(DEMO_TEAM_SIZES)(
  'Units panel volley summary, %i per side',
  (size) => {
    const scenario = createDemoScenario(size, catalog);
    const locks = scenario.steps
      .map((step, index) => ({ step, index }))
      .filter(({ step }) => step.lock === 'shooting');

    it('has a scripted shooting lock with a volley to summarise', () => {
      expect(locks.length).toBeGreaterThan(0);
      for (const { step } of locks)
        expect(step.volley?.length ?? 0).toBeGreaterThan(0);
    });

    it.each(locks.map(({ step, index }) => [step.id, index] as const))(
      'keeps %s outcomes hidden before its result is shown',
      (_id, index) => {
        const lock = scenario.steps[index];
        const threshold = demoResultProgress(lock);
        const clock = fakeClock(0);
        const panel = renderUnits(scenario, playback(index, clock));

        for (const progress of [0, threshold / 2]) {
          act(() => clock.set(progress));
          const breakdown = within(panel).queryByTestId(
            'demo-volley-breakdown',
          );
          if (!breakdown) continue;
          expect(breakdown.textContent ?? '').not.toMatch(OUTCOME);
          for (const button of within(breakdown).queryAllByRole('button'))
            expect(button).not.toHaveAccessibleName(OUTCOME);
        }
      },
    );

    it.each(locks.map(({ step, index }) => [step.id, index] as const))(
      'lists every %s shot once and replays the matching review',
      (_id, index) => {
        const lock = scenario.steps[index];
        const volley = lock.volley ?? [];
        const clock = fakeClock(0);
        const play = playback(index, clock);
        const panel = renderUnits(scenario, play);

        act(() => clock.set(demoResultProgress(lock)));
        const breakdown = within(panel).getByTestId('demo-volley-breakdown');
        const buttons = within(breakdown).getAllByRole('button');
        expect(buttons).toHaveLength(volley.length);

        const claimed = new Set<HTMLElement>();
        volley.forEach((shot, i) => {
          const parts = [
            unitName(lock, shot.payload.attackerId),
            unitName(lock, shot.payload.targetId),
            shot.weaponName,
          ];
          const matches = buttons.filter((button) => {
            const label = `${button.getAttribute('aria-label') ?? ''} ${button.textContent ?? ''}`;
            return parts.every((part) => label.includes(part));
          });
          expect(matches).toHaveLength(1);
          const button = matches[0];
          claimed.add(button);

          const outcome = shot.payload.hit ? /\bhits?\b/i : /\bmiss(es|ed)?\b/i;
          const opposite = shot.payload.hit
            ? /\bmiss(es|ed)?\b/i
            : /\bhits?\b/i;
          for (const part of parts)
            expect(button).toHaveAccessibleName(new RegExp(escapeRegExp(part)));
          expect(button).toHaveAccessibleName(outcome);
          expect(button).not.toHaveAccessibleName(opposite);

          const callsBefore = (play.playStep as jest.Mock).mock.calls.length;
          fireEvent.click(button);
          expect(play.playStep).toHaveBeenCalledTimes(callsBefore + 1);
          expect(play.playStep).toHaveBeenLastCalledWith(
            reviewIndex(scenario, shot, lock.turn, i + 1),
          );
        });
        expect(claimed.size).toBe(volley.length);
      },
    );
  },
);
