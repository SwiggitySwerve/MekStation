import { fogViewOf } from '@/testing/fogViewOf';
import { Facing } from '@/types/gameplay';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const {
  GameSide,
  GameplayLayout,
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
  renderLayout,
  screen,
} = H;

type IGameSession = H.IGameSession;
describe('12.1 Token selection swaps record sheet', () => {
  it("shows the selected unit's name and updates when selection changes", () => {
    // First render with player unit selected.
    const { rerender, session } = renderLayout({
      selectedUnitId: 'unit-player-1',
    });

    const header1 = screen.getByTestId('record-sheet-unit-name');
    expect(header1).toHaveTextContent(/Atlas/i);

    // Re-render with the opponent unit selected; the record sheet's
    // unit name header must swap to reflect the new selection.
    rerender(
      <GameplayLayout
        session={session}
        selectedUnitId="unit-opponent-1"
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
        isPlayerTurn={true}
        unitWeapons={createDemoWeapons()}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        pilotNames={createDemoPilotNames()}
        heatSinks={createDemoHeatSinks()}
        unitSpas={createDemoUnitSpas()}
        playerSide={GameSide.Player}
      />,
    );

    // Wave 7.2 PR-F: opponent units now route through TacticalUnitInspector
    // (applies opponent intel redaction per spec) instead of the legacy
    // RecordSheetBody. At the default 'rough' visibility tier the chassis
    // name is still visible (silhouette-level recognition); the precise
    // heat / armor / structure numerics are hidden until 'exact' tier.
    const header2 = screen.getByTestId('inspector-unit-name');
    expect(header2).toHaveTextContent(/Hunchback/i);

    // Inspector exposes the opponent target view (kind === 'target')
    // rather than the friendly record sheet.
    expect(screen.getByTestId('inspector-target')).toBeTruthy();
  });

  it('draws an unseen enemy where the view last knew it', () => {
    const session = createDemoSession();
    const foggedSession: IGameSession = {
      ...session,
      sideOwners: {
        [GameSide.Player]: 'pid_player',
        [GameSide.Opponent]: 'pid_opponent',
      },
      config: { ...session.config, fogOfWar: true },
      currentState: {
        ...session.currentState,
        units: {
          ...session.currentState.units,
          'unit-opponent-1': {
            ...session.currentState.units['unit-opponent-1'],
            position: { q: 20, r: 0 },
          },
        },
        fogView: fogViewOf({
          'unit-opponent-1': {
            seen: false,
            lastKnown: { position: { q: 2, r: 0 }, facing: Facing.North },
          },
        }),
      },
    };

    renderLayout({ session: foggedSession });

    expect(screen.getByTestId('unit-token-unit-opponent-1')).toHaveAttribute(
      'data-fog-status',
      'lastKnown',
    );
    expect(
      screen.queryByTestId('unit-valid-target-ring'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('sensor-ring-unit-player-1')).toBeInTheDocument();
  });
});
