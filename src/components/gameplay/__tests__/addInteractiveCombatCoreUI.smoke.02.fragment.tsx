import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const {
  createInteractiveSessionStub,
  createSmallLaser,
  createWeaponPhaseSession,
  renderLayout,
  screen,
} = H;

describe('Weapon attack map target rings', () => {
  it('does not ring an out-of-range enemy even when the store lists it as a target', () => {
    const session = createWeaponPhaseSession(5);
    renderLayout({
      session,
      selectedUnitId: 'unit-player-1',
      validTargetIds: ['unit-opponent-1'],
      unitWeapons: { 'unit-player-1': [createSmallLaser()] },
      interactiveSession: createInteractiveSessionStub(session),
    });

    expect(
      screen.queryByTestId('unit-valid-target-ring'),
    ).not.toBeInTheDocument();
  });

  it('rings weapon targets only after shared combat projection marks them legal', () => {
    const session = createWeaponPhaseSession(2);
    renderLayout({
      session,
      selectedUnitId: 'unit-player-1',
      validTargetIds: [],
      unitWeapons: { 'unit-player-1': [createSmallLaser()] },
      interactiveSession: createInteractiveSessionStub(session),
    });

    expect(screen.getByTestId('unit-valid-target-ring')).toBeInTheDocument();
  });
});
