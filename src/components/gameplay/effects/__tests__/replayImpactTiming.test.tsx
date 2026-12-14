import { StrictMode } from 'react';

import {
  act,
  buildEvent,
  damagePayload,
  DebrisCloud,
  GameEventType,
  HitLocationFlash,
  type IGameEvent,
  render,
  screen,
  unitDestroyedPayload,
} from './damageFeedbackEffects.test-helpers';

const hit = buildEvent('hit', GameEventType.DamageApplied, damagePayload());
const destroyed = buildEvent(
  'destroyed',
  GameEventType.UnitDestroyed,
  unitDestroyedPayload(),
  2,
);
const later = buildEvent(
  'later',
  GameEventType.DamageApplied,
  damagePayload({ unitId: 'another' }),
  3,
);
const flash = 'hit-location-flash-u1-rightArm';
const cloud = 'debris-cloud-u1';

function frame(events?: readonly IGameEvent[], unitId = 'u1') {
  return (
    <svg>
      <HitLocationFlash
        unitId={unitId}
        events={events}
        prefersReducedMotion={false}
      />
      <DebrisCloud
        unitId={unitId}
        events={events}
        prefersReducedMotion={false}
      />
    </svg>
  );
}

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

describe('replay damage effect timing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps the original flash and debris deadlines when more events arrive', () => {
    const { rerender } = render(frame([hit, destroyed]));
    advance(100);
    expect(screen.getByTestId(flash)).toBeVisible();
    expect(screen.getByTestId(cloud)).toBeVisible();
    rerender(frame([hit, destroyed, later]));
    advance(150);
    expect(screen.queryByTestId(flash)).toBeNull();
    expect(screen.getByTestId(cloud)).toBeVisible();
    advance(550);
    expect(screen.queryByTestId(cloud)).toBeNull();
  });

  it('clears active effects on rewind and replays only the removed event', () => {
    const { rerender } = render(frame([hit, destroyed]));
    advance(100);
    rerender(frame([hit]));
    expect(screen.queryByTestId(cloud)).toBeNull();
    expect(screen.getByTestId(flash)).toBeVisible();
    advance(150);
    rerender(frame([hit, destroyed]));
    advance(0);
    expect(screen.getByTestId(cloud)).toBeVisible();
    expect(screen.queryByTestId(flash)).toBeNull();
    rerender(frame());
    expect(screen.queryByTestId(cloud)).toBeNull();
    rerender(frame([hit]));
    advance(0);
    expect(screen.getByTestId(flash)).toBeVisible();
    rerender(frame([]));
    expect(screen.queryByTestId(flash)).toBeNull();
  });

  it('cancels pending transferred flashes when the hit leaves the prefix', () => {
    const transfer = buildEvent('transfer', GameEventType.DamageApplied, {
      ...damagePayload(),
      fromLocation: 'left_arm',
      toLocation: 'right_torso',
    });
    const { rerender } = render(frame([transfer]));
    advance(100);
    rerender(frame([transfer, later]));
    advance(150);
    expect(
      screen.getByTestId('hit-location-flash-u1-rightTorso'),
    ).toBeVisible();
    rerender(frame([]));
    expect(screen.queryByTestId('hit-location-flashes-u1')).toBeNull();
    rerender(frame([transfer]));
    advance(10);
    rerender(frame([]));
    advance(240);
    expect(screen.queryByTestId('hit-location-flashes-u1')).toBeNull();
  });

  it('never transfers active bursts to another token that reuses a component', () => {
    const { rerender } = render(frame([hit, destroyed]));
    advance(10);
    rerender(frame([hit, destroyed], 'other'));
    expect(screen.queryByTestId('hit-location-flashes-other')).toBeNull();
    expect(screen.queryByTestId('debris-cloud-other')).toBeNull();
  });

  it('runs each effect once after Strict Mode cleanup and releases all timers on unmount', () => {
    const { unmount } = render(
      <StrictMode>{frame([hit, destroyed])}</StrictMode>,
    );
    advance(0);
    expect(screen.getAllByTestId(flash)).toHaveLength(1);
    expect(screen.getAllByTestId('debris-cloud-burst')).toHaveLength(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});
