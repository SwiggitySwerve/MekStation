import '@testing-library/jest-dom';
import { MovementType } from '@/types/gameplay';

import {
  BATTLE_KINDS,
  GamePhase,
  createDemoSession,
  createInteractiveSessionStub,
  fireEvent,
  renderLayout,
  screen,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

describe('GameplayLayout shared tactical projection frame', () => {
  it.each(BATTLE_KINDS)(
    'drives map overlays and dock movement previews of %s from the same projection frame',
    (_name, kind) => {
      const blockedReason = 'Shared frame blocks the destination';
      const session = createDemoSession();
      const movementSession = kind({
        ...session,
        currentState: {
          ...session.currentState,
          phase: GamePhase.Movement,
          units: {
            ...session.currentState.units,
            'unit-player-1': {
              ...session.currentState.units['unit-player-1'],
              position: { q: 0, r: 0 },
            },
          },
        },
      });

      renderLayout({
        session: movementSession,
        interactiveSession: createInteractiveSessionStub(movementSession),
        selectedUnitId: 'unit-player-1',
        resolveMovementHover: () => ({
          movementRange: [
            {
              hex: { q: 1, r: 0 },
              mpCost: 6,
              terrainCost: 2,
              elevationDelta: 1,
              elevationCost: 1,
              heatGenerated: 2,
              reachable: false,
              movementType: MovementType.Walk,
              movementMode: 'walk',
              blockedReason,
              movementInvalidReason: 'TerrainBlocked',
              movementInvalidDetails: blockedReason,
            },
          ],
          hoverMovementInfo: undefined,
          highlightPath: [],
          hoverMpCost: undefined,
          hoverUnreachable: false,
        }),
      });
      fireEvent.mouseEnter(screen.getByTestId('hex-1-0'));

      expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
        'data-tactical-projection-frame-source',
        'shared-engine-projection',
      );
      expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
        'data-tactical-projection-coverage-status',
        'complete',
      );
      expect(screen.getByTestId('map-panel')).toBeVisible();

      const blockedHex = screen.getByTestId('hex-1-0');
      expect(blockedHex).toHaveAttribute('data-reachable', 'false');
      expect(blockedHex).toHaveAttribute(
        'data-tactical-projection-movement-status',
        'blocked',
      );
      expect(blockedHex).toHaveAttribute(
        'data-tactical-projection-blocked-reasons',
        expect.stringContaining(blockedReason),
      );

      const blockedOverlay = screen.getByTestId('hex-overlay-1-0');
      expect(blockedOverlay).toHaveAttribute(
        'data-hex-overlay-kind',
        'movement-blocked',
      );
      expect(blockedOverlay).toHaveAttribute(
        'data-movement-non-color-encoding',
        'blocked-cross-hatch',
      );
      expect(
        screen.getByTestId('blocked-movement-glyph-1-0'),
      ).toHaveTextContent('!');

      const preview = screen.getByTestId('command-preview-movement');
      expect(preview).toHaveAttribute(
        'data-command-preview-unreachable',
        'true',
      );
      expect(preview).toHaveAttribute('data-command-preview-mp-cost', '6');
      expect(screen.getByTestId('command-preview-reason')).toHaveTextContent(
        blockedReason,
      );
    },
  );
});
