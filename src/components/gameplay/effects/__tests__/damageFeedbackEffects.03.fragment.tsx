import type { IMechToken } from '@/types/gameplay';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { uniformBipedLocations } from '../../sprites/__tests__/uniformBipedLocations.test-helpers';
import {
  GameEventType,
  GameSide,
  HexMapDisplay,
  act,
  buildEvent,
  damagePayload,
  render,
  screen,
  token,
  type IGameEvent,
} from './damageFeedbackEffects.test-helpers';

/** A battle's log is never empty: what follows this event is news. */
const battleStart = buildEvent(
  'battle-start',
  GameEventType.GameStarted,
  { firstSide: GameSide.Player },
  0,
);

const map = (mapToken: IMechToken, log: readonly IGameEvent[]) => (
  <HexMapDisplay
    size={hexagonOf(2)}
    tokens={[mapToken]}
    events={log}
    selectedHex={null}
  />
);

describe('damage feedback battlefield integration', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(1);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  // Any transform on the map container, even a zero translate3d, keeps it on
  // its own compositor layer, the same trap as the camera layer's rest
  // will-change (#3489/#3538). It carries a transform only while a shake is
  // live (W2.7-shakepromote).
  it('sets a container transform only while a screen shake is live', () => {
    const mapToken = token();
    const container = () => screen.getByTestId('hex-map-container');
    const { rerender } = render(map(mapToken, [battleStart]));
    expect(container().style.transform).toBe('');
    // Without the rest transform, isolate keeps the container a stacking
    // context, so its z-10/z-40 children never paint over map-panel overlays.
    expect(container()).toHaveClass('isolate');

    const heavyHit = buildEvent(
      'shake-hit',
      GameEventType.DamageApplied,
      damagePayload({ location: 'CT', damage: 25 }),
    );
    rerender(map(mapToken, [battleStart, heavyHit]));
    expect(container().style.transform).toBe('translate3d(8px, 8px, 0)');

    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(container().style.transform).toBe('');
  });

  it('triggers shake and CT flash for a non-lethal 25 damage center-torso hit', () => {
    const damageEvent = buildEvent(
      'ct-hit-25',
      GameEventType.DamageApplied,
      damagePayload({
        location: 'CT',
        damage: 25,
        armorRemaining: 75,
        structureRemaining: 16,
        locationDestroyed: false,
      }),
    );
    const mapToken = token({
      armorPipState: {
        archetype: 'humanoid',
        locations: uniformBipedLocations('full'),
      },
    });
    const events = [battleStart, damageEvent] as const;

    const { rerender } = render(map(mapToken, [battleStart]));
    rerender(map(mapToken, events));

    act(() => {
      jest.advanceTimersByTime(0);
    });

    expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
      'data-screen-shake-transform',
      'translate3d(8px, 8px, 0)',
    );
    expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
      'data-screen-shake-active',
      'true',
    );
    expect(
      screen.getByTestId('hit-location-flash-u1-centerTorso'),
    ).toBeInTheDocument();
  });
});
