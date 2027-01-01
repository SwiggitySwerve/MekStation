import { hexagonOf } from '@/utils/gameplay/boardShape';

import * as H from './HexMapDisplay.movementAnimation.test-helpers';

const {
  GameSide,
  HexMapDisplay,
  hexToPixel,
  makeToken,
  render,
  screen,
  resetAnimationQueueAroundEach,
  renderDelayedKillShot,
} = H;

describe('HexMapDisplay tactical visual layers', () => {
  resetAnimationQueueAroundEach();

  it('mounts attack and persistent damage effect layers when a shot arrives', () => {
    renderDelayedKillShot();

    expect(screen.getByTestId('attack-effects-layer')).toBeInTheDocument();
    expect(
      screen.getByTestId('attack-effect-event-attack_resolved-1'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('persistent-effects-layer')).toBeInTheDocument();
    expect(screen.getByTestId('wreck-marker-target')).toBeInTheDocument();
  });

  it('renders sensor rings and last-known fog contacts on the tactical map', () => {
    const scout = makeToken({
      unitId: 'scout',
      sensorRange: 3,
      position: { q: 0, r: 0 },
    });
    const contact = makeToken({
      unitId: 'contact',
      name: 'Last Contact',
      side: GameSide.Opponent,
      fogStatus: 'lastKnown',
      sensorRange: 2,
      position: { q: 3, r: 0 },
      lastKnownPosition: { q: 1, r: 0 },
    });
    const hidden = makeToken({
      unitId: 'hidden-contact',
      side: GameSide.Opponent,
      fogStatus: 'hidden',
      sensorRange: 4,
      position: { q: -2, r: 1 },
    });

    render(
      <HexMapDisplay
        mapId="map-1"
        size={hexagonOf(3)}
        tokens={[scout, contact, hidden]}
        selectedHex={null}
      />,
    );

    expect(screen.getByTestId('sensor-rings-layer')).toBeInTheDocument();
    const scoutRing = screen.getByTestId('sensor-ring-scout');
    const contactRing = screen.getByTestId('sensor-ring-contact');
    const contactDisplayCenter = hexToPixel({ q: 1, r: 0 });

    expect(scoutRing).toHaveAttribute('data-sensor-range-hexes', '3');
    expect(scoutRing).toHaveAttribute('data-sensor-radius-px', '180');
    expect(scoutRing).toHaveAttribute('data-sensor-display-position', '0,0');
    expect(scoutRing).toHaveAttribute('data-sensor-source-position', '0,0');
    expect(scoutRing).toHaveAttribute('data-sensor-position-source', 'current');
    expect(scoutRing).toHaveAttribute('data-sensor-fog-status', 'visible');
    expect(scoutRing).toHaveAccessibleName(
      'Unit sensor ring; range 3 hexes; displayed at 0,0; source 0,0; position source current; visibility visible',
    );

    expect(contactRing).toHaveAttribute('data-sensor-range-hexes', '2');
    expect(contactRing).toHaveAttribute('data-sensor-radius-px', '120');
    expect(contactRing).toHaveAttribute('data-sensor-display-position', '1,0');
    // Fog: the contact's live hex (3,0) is not the viewer's to know.
    expect(contactRing).not.toHaveAttribute('data-sensor-source-position');
    expect(contactRing).toHaveAttribute(
      'data-sensor-position-source',
      'last-known',
    );
    expect(contactRing).toHaveAttribute('data-sensor-fog-status', 'lastKnown');
    expect(contactRing).toHaveAttribute('cx', `${contactDisplayCenter.x}`);
    expect(contactRing).toHaveAttribute('cy', `${contactDisplayCenter.y}`);
    expect(contactRing).toHaveAccessibleName(
      'Unknown contact sensor ring; range 2 hexes; displayed at 1,0; position source last-known; visibility lastKnown',
    );
    expect(screen.queryByTestId('sensor-ring-hidden-contact')).toBeNull();
    expect(screen.getByTestId('fog-marker-contact')).toBeInTheDocument();
  });
});
