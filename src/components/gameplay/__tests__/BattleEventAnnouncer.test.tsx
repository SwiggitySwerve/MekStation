/**
 * BattleEventAnnouncer speaks only new events about units the viewer sees,
 * once each, in the event log's words without its glyphs.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

import { BattleEventAnnouncer } from '../BattleEventAnnouncer';

function token(
  unitId: string,
  name: string,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name,
    designation: name,
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

let sequence = 0;

function event(
  type: GameEventType,
  payload: Record<string, unknown>,
): IGameEvent {
  sequence += 1;
  return {
    id: `event-${sequence}`,
    gameId: 'game',
    sequence,
    timestamp: '2026-12-23T00:00:00.000Z',
    type,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload: payload as unknown as IGameEvent['payload'],
  };
}

const critical = (unitId: string, componentName = 'Gyro'): IGameEvent =>
  event(GameEventType.CriticalHitResolved, {
    unitId,
    location: 'center_torso',
    slotIndex: 0,
    componentType: 'gyro',
    componentName,
    effect: 'hit',
    destroyed: false,
  });

const destroyed = (unitId: string): IGameEvent =>
  event(GameEventType.UnitDestroyed, { unitId, cause: 'damage' });

const ATLAS = token('atlas', 'Atlas AS7-D');
const TOKENS = [ATLAS];

function mount(
  events: readonly IGameEvent[] = [],
  tokens: readonly IUnitToken[] = TOKENS,
) {
  const draw = (
    nextEvents: readonly IGameEvent[],
    nextTokens: readonly IUnitToken[],
    sessionId: string,
    live: boolean,
  ) => (
    <BattleEventAnnouncer
      sessionId={sessionId}
      events={nextEvents}
      tokens={nextTokens}
      live={live}
    />
  );
  const view = render(draw(events, tokens, 's1', true));
  return (
    nextEvents: readonly IGameEvent[],
    nextTokens: readonly IUnitToken[] = tokens,
    sessionId = 's1',
    live = true,
  ) => view.rerender(draw(nextEvents, nextTokens, sessionId, live));
}

const spoken = (): string =>
  screen.getByTestId('battle-event-announcer').textContent ?? '';

describe('BattleEventAnnouncer', () => {
  it('is a polite live region that says nothing about history', () => {
    const history = [critical('atlas'), destroyed('atlas')];
    const update = mount(history);
    const region = screen.getByTestId('battle-event-announcer');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(spoken()).toBe('');
    // The same events in a rebuilt array are still history.
    update([...history]);
    expect(spoken()).toBe('');
    // Another session's log is history too.
    update([critical('atlas')], TOKENS, 's2');
    expect(spoken()).toBe('');
  });

  it('says nothing for events that arrive while history is loading', () => {
    const update = mount();
    const replayed = [critical('atlas')];
    update(replayed, TOKENS, 's1', false);
    update(replayed, TOKENS, 's1', true);
    expect(spoken()).toBe('');
  });

  it('speaks a new critical once, without the log glyph', () => {
    const update = mount();
    const hit = critical('atlas');
    update([hit]);
    expect(spoken()).toBe("Critical: Gyro hit in Atlas's Center Torso.");
    const node = screen.getByTestId('battle-event-announcer').firstChild;
    update([hit]);
    expect(screen.getByTestId('battle-event-announcer').firstChild).toBe(node);
  });

  it('joins explosions, lost locations and pilot states into one message', () => {
    const update = mount();
    update([
      event(GameEventType.AmmoExplosion, {
        unitId: 'atlas',
        location: 'left_torso',
        damage: 40,
        source: 'CritInduced',
      }),
      event(GameEventType.LocationDestroyed, {
        unitId: 'atlas',
        location: 'left_torso',
      }),
      event(GameEventType.PilotHit, {
        unitId: 'atlas',
        wounds: 2,
        totalWounds: 2,
        source: 'ammo_explosion',
        consciousnessCheckPassed: false,
      }),
    ]);
    expect(spoken()).toBe(
      'Atlas: Ammo exploded in Left Torso: 40 damage. ' +
        'Atlas: Left Torso destroyed. ' +
        'Atlas: Pilot takes 2 hits (2/6 wounds, ammo explosion) — pilot unconscious.',
    );
  });

  it('leaves out ordinary damage and a wound the pilot shook off', () => {
    const update = mount();
    update([
      event(GameEventType.DamageApplied, { unitId: 'atlas', damage: 5 }),
      event(GameEventType.PilotHit, {
        unitId: 'atlas',
        wounds: 1,
        totalWounds: 1,
        source: 'head_hit',
        consciousnessCheckPassed: true,
      }),
    ]);
    expect(spoken()).toBe('');
  });

  it('gives the most important first and counts the rest', () => {
    const update = mount();
    update([
      ...['A', 'B', 'C', 'D', 'E', 'F'].map((part) => critical('atlas', part)),
      destroyed('atlas'),
    ]);
    expect(spoken()).toMatch(/^Atlas destroyed \(cumulative damage\)\. /);
    expect(spoken()).toContain('Critical: D hit');
    expect(spoken()).not.toContain('Critical: E hit');
    expect(spoken()).toContain('. 2 more events.');
  });

  it('says nothing about a unit fog hides', () => {
    const hidden = [token('atlas', 'Atlas AS7-D', { fogStatus: 'lastKnown' })];
    const update = mount([], hidden);
    update([
      critical('atlas'),
      destroyed('atlas'),
      event(GameEventType.UnitDestroyed, { unitId: 'atlas' }),
      critical('unlisted'),
    ]);
    expect(spoken()).toBe('');
  });

  it('speaks the reduced destruction of a unit that was seen until then', () => {
    const seen = [token('atlas', 'Atlas AS7-D', { fogStatus: 'visible' })];
    const gone = [token('atlas', 'Atlas AS7-D', { fogStatus: 'lastKnown' })];
    const update = mount([], seen);
    update([event(GameEventType.UnitDestroyed, { unitId: 'atlas' })], gone);
    expect(spoken()).toBe('Atlas destroyed.');
  });

  it('keeps quiet about an id-only destruction on an unmarked board', () => {
    const update = mount();
    update([event(GameEventType.UnitDestroyed, { unitId: 'atlas' })]);
    expect(spoken()).toBe('');
  });
});
