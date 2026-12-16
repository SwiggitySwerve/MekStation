/**
 * Dock height stays stable under the movement composer.
 *
 * While the Movement Intent Composer is active, per-hex hover and the
 * composer already show movement costs and blocked reasons. The dock's
 * legacy Move Preview / Blocked Move panel would repeat them and appear
 * or disappear as hover changes under the pointer, which resizes the dock
 * and moves its buttons under the cursor. The dock therefore leaves the
 * movement preview out while the composer is active. Weapon, physical and
 * no-composer previews are unchanged.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import type { IMovementComposerContext } from '../../MovementIntentComposer';

import * as H from './TacticalActionDock.test-helpers';

jest.mock('../../MovementIntentComposer', () => ({
  MovementIntentComposer: () => <div data-testid="movement-intent-composer" />,
}));
jest.mock('../../AttackIntentComposer', () => ({
  AttackIntentComposer: () => <div data-testid="attack-intent-composer" />,
}));

const {
  GamePhase,
  TacticalActionDock,
  makeCombatInfo,
  makeCtx,
  makeMovementInfo,
  makePhysicalOption,
  makeWeapon,
  render,
  screen,
} = H;

function composer(active: boolean): IMovementComposerContext {
  return {
    active,
    capability: null,
    unit: null,
    commandContext: makeCtx({ phase: GamePhase.Movement }),
    startHex: null,
    startFacing: 0,
    movementHeatProfile: undefined,
  } as IMovementComposerContext;
}

function renderMovementDock(
  intentComposer: IMovementComposerContext | undefined,
  hoverUnreachable: boolean,
): ReturnType<typeof render> {
  return render(
    <TacticalActionDock
      ctx={makeCtx({ phase: GamePhase.Movement })}
      shellMode="combat"
      onAction={jest.fn()}
      intentComposer={intentComposer}
      previewInputs={{
        movementInfo: makeMovementInfo({ reachable: !hoverUnreachable }),
        hoverUnreachable,
      }}
    />,
  );
}

describe('TacticalActionDock movement preview under the composer', () => {
  it.each([true, false])(
    'adds no movement preview while the composer is active (unreachable=%s)',
    (hoverUnreachable) => {
      renderMovementDock(composer(true), hoverUnreachable);

      expect(
        screen.getByTestId('movement-intent-composer'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('command-preview-movement')).toBeNull();
      expect(screen.queryByText('Move Preview')).toBeNull();
      expect(screen.queryByText('Blocked Move')).toBeNull();
    },
  );

  it('keeps the dock content identical as hover moves between hexes', () => {
    const { container, rerender } = renderMovementDock(composer(true), false);
    const before = container.innerHTML;
    rerender(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.Movement })}
        shellMode="combat"
        onAction={jest.fn()}
        intentComposer={composer(true)}
        previewInputs={{}}
      />,
    );
    expect(container.innerHTML).toBe(before);
  });

  it.each([
    ['without a composer', undefined],
    ['with an inactive composer', composer(false)],
  ])('keeps the legacy movement preview %s', (_label, intentComposer) => {
    renderMovementDock(intentComposer, true);

    const preview = screen.getByTestId('command-preview-movement');
    expect(preview).toHaveTextContent('Blocked Move');
    expect(screen.getByTestId('command-preview-reason')).toHaveTextContent(
      'Destination is blocked by terrain',
    );
  });

  it('keeps the weapon preview', () => {
    render(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.WeaponAttack, targetUnitId: null })}
        shellMode="combat"
        onAction={jest.fn()}
        previewInputs={{
          combatInfo: makeCombatInfo(),
          weaponStatuses: [makeWeapon()],
        }}
      />,
    );

    expect(screen.getByTestId('command-preview-weapon')).toHaveAttribute(
      'data-command-preview-target',
      'enemy-x',
    );
  });

  it('keeps the physical preview', () => {
    render(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.PhysicalAttack, targetUnitId: null })}
        shellMode="combat"
        onAction={jest.fn()}
        previewInputs={{
          physicalTargetUnitId: 'enemy-x',
          physicalAttackOption: makePhysicalOption(),
        }}
      />,
    );

    expect(screen.getByTestId('command-preview-physical')).toHaveAttribute(
      'data-command-preview-target',
      'enemy-x',
    );
  });
});
