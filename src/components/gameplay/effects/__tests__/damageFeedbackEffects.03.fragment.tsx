import * as H from './damageFeedbackEffects.test-helpers';

const {
  DamageEffectDefinitions,
  DebrisCloud,
  EngineFire,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  HexMapDisplay,
  HitLocationFlash,
  PersistentEffectsLayer,
  React,
  SmokePuff,
  TokenUnitType,
  act,
  armorStateWithDestroyed,
  buildEvent,
  damagePayload,
  effectAnchorForLocation,
  engineCritPayload,
  expectedSmokeTransform,
  hexToPixel,
  locationDestroyedPayload,
  render,
  screen,
  svgRender,
  token,
  uniformBipedLocations,
  unitDestroyedPayload,
  within,
} = H;

type ArmorPipState = H.ArmorPipState;
type BipedPipLocation = H.BipedPipLocation;
type DamageAppliedPayloadWithTransfer = H.DamageAppliedPayloadWithTransfer;
type EffectLocation = H.EffectLocation;
type ICriticalHitResolvedPayload = H.ICriticalHitResolvedPayload;
type IDamageAppliedPayload = H.IDamageAppliedPayload;
type IGameEvent = H.IGameEvent;
type ILocationDestroyedPayload = H.ILocationDestroyedPayload;
type IUnitDestroyedPayload = H.IUnitDestroyedPayload;
type IUnitToken = H.IUnitToken;
type PipLocationState = H.PipLocationState;
/** A battle's log is never empty: what follows this event is news. */
const battleStart = buildEvent(
  'battle-start',
  GameEventType.GameStarted,
  { firstSide: GameSide.Player },
  0,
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
    const { rerender } = render(
      <HexMapDisplay
        radius={2}
        tokens={[mapToken]}
        events={[battleStart]}
        selectedHex={null}
      />,
    );
    expect(container().style.transform).toBe('');
    // Without the rest transform, isolate keeps the container a stacking
    // context, so its z-10/z-40 children never paint over map-panel overlays.
    expect(container()).toHaveClass('isolate');

    const heavyHit = buildEvent(
      'shake-hit',
      GameEventType.DamageApplied,
      damagePayload({ location: 'CT', damage: 25 }),
    );
    rerender(
      <HexMapDisplay
        radius={2}
        tokens={[mapToken]}
        events={[battleStart, heavyHit]}
        selectedHex={null}
      />,
    );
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

    const map = (log: readonly IGameEvent[]) => (
      <HexMapDisplay
        radius={2}
        tokens={[mapToken]}
        events={log}
        selectedHex={null}
      />
    );
    const { rerender } = render(map([battleStart]));
    rerender(map(events));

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
    expect(
      events.some(
        (event) =>
          event.type === GameEventType.UnitDestroyed ||
          event.type === GameEventType.LocationDestroyed,
      ),
    ).toBe(false);
  });
});
