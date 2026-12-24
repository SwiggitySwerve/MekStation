/**
 * Every unit type shows damage numbers, critical bursts and pilot wounds, and
 * none of them for a unit fog hides, now or after it comes back into view.
 */

import * as H from './UnitTokenForType.test-helpers';

const {
  GameEventType,
  React,
  TokenUnitType,
  UnitTokenForType,
  VehicleMotionType,
  act,
  makeEvent,
  makeToken,
  render,
  screen,
} = H;

const damage = (sequence: number, extra: Record<string, unknown> = {}) =>
  makeEvent(
    GameEventType.DamageApplied,
    {
      unitId: 'unit-1',
      location: 'front',
      damage: 7,
      armorRemaining: 3,
      structureRemaining: 5,
      locationDestroyed: false,
      ...extra,
    },
    sequence,
  );

const critical = (sequence: number) =>
  makeEvent(
    GameEventType.CriticalHitResolved,
    { unitId: 'unit-1' } as never,
    sequence,
  );

const wound = (sequence: number) =>
  makeEvent(
    GameEventType.PilotHit,
    { unitId: 'unit-1', totalWounds: 1 } as never,
    sequence,
  );

const FEEDBACK = [
  'damage-floater',
  'crit-hit-overlay',
  'pilot-wound-flash',
] as const;

function draw(ui: React.ReactElement) {
  const view = render(<svg>{ui}</svg>);
  return (next: React.ReactElement) => view.rerender(<svg>{next}</svg>);
}

const settle = () => act(() => void jest.advanceTimersByTime(60));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('damage feedback on every unit type', () => {
  it.each(Object.values(TokenUnitType))('draws all three on %s', (unitType) => {
    draw(
      <UnitTokenForType
        token={makeToken({ unitType })}
        onClick={jest.fn()}
        events={[damage(1), critical(2), wound(3)]}
      />,
    );
    settle();
    for (const id of FEEDBACK) {
      expect(screen.getAllByTestId(id)).toHaveLength(1);
    }
  });

  it.each([
    [
      'an aerospace critical recorded on its damage',
      damage(1, {
        aerospaceEvents: [{ type: 'ComponentDestroyed', unitId: 'unit-1' }],
      }),
      true,
    ],
    [
      'a vehicle motive hit',
      makeEvent(GameEventType.MotiveDamaged, {
        unitId: 'unit-1',
        severity: 'minor',
        mpPenalty: 1,
      }),
      true,
    ],
    [
      'a motive roll with no effect',
      makeEvent(GameEventType.MotiveDamaged, {
        unitId: 'unit-1',
        severity: 'none',
        mpPenalty: 0,
      }),
      false,
    ],
  ])('bursts for %s: %#', (_name, event, bursts) => {
    draw(
      <UnitTokenForType
        token={makeToken({ unitType: TokenUnitType.Vehicle })}
        onClick={jest.fn()}
        events={[event]}
      />,
    );
    settle();
    expect(screen.queryByTestId('crit-hit-overlay') !== null).toBe(bursts);
  });

  it('shows nothing for a hidden vehicle, then nothing it took unseen', () => {
    const vehicle = (fogStatus: 'visible' | 'hidden') =>
      makeToken({
        unitType: TokenUnitType.Vehicle,
        vehicleMotionType: VehicleMotionType.Tracked,
        fogStatus,
      });
    const events = [damage(1), critical(2), wound(3)];
    const update = draw(
      <UnitTokenForType
        token={vehicle('hidden')}
        onClick={jest.fn()}
        events={events}
      />,
    );
    const nothing = () => {
      settle();
      for (const id of FEEDBACK) expect(screen.queryByTestId(id)).toBeNull();
    };
    nothing();
    update(
      <UnitTokenForType
        token={vehicle('visible')}
        onClick={jest.fn()}
        events={[...events]}
      />,
    );
    nothing();
  });
});
