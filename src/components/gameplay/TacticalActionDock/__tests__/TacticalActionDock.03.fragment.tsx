import * as H from './TacticalActionDock.test-helpers';

const {
  GamePhase,
  TacticalActionDock,
  fireEvent,
  makeCtx,
  makePhysicalOption,
  render,
  screen,
} = H;

describe('TacticalActionDock', () => {
  it('renders a blocked physical preview from shared restriction inputs', () => {
    const onAction = jest.fn();
    render(
      <TacticalActionDock
        ctx={makeCtx({
          phase: GamePhase.PhysicalAttack,
          targetUnitId: null,
        })}
        shellMode="combat"
        onAction={onAction}
        previewInputs={{
          physicalTargetUnitId: 'enemy-x',
          physicalAttackOption: makePhysicalOption({
            attackType: 'charge',
            toHit: {
              baseToHit: 5,
              finalToHit: Number.POSITIVE_INFINITY,
              modifiers: [],
              allowed: false,
              restrictionReasonCode: 'NoRunThisTurn',
            },
            damage: {
              targetDamage: 13,
              attackerDamage: 3,
              targetPSR: true,
              attackerPSR: true,
              attackerPSRModifier: 0,
              hitTable: 'kick',
              targetDisplaced: false,
            },
            selfRisk: {
              damageToAttacker: 3,
              pilotingSkillRoll: {
                trigger: 'ChargeCompleted',
                required: true,
              },
              onMiss: 'None',
            },
            restrictionsFailed: ['NoRunThisTurn'],
          }),
        }}
      />,
    );

    const preview = screen.getByTestId('command-preview-physical');
    expect(preview).toHaveAttribute('data-command-preview-attackable', 'false');
    expect(preview).toHaveAttribute(
      'data-command-preview-restrictions',
      'NoRunThisTurn',
    );
    expect(preview).not.toHaveAttribute('data-command-preview-to-hit');
    expect(preview).toHaveTextContent('Blocked Physical');
    expect(preview).toHaveTextContent('TN -');
    expect(preview).toHaveTextContent('Damage 13');
    expect(preview).toHaveTextContent('Self 3');
    expect(screen.getByTestId('command-preview-reason')).toHaveTextContent(
      'Charge requires running this round',
    );

    const charge = screen.getByTestId('command-btn-physical.charge');
    expect(charge).toBeDisabled();
    fireEvent.mouseEnter(charge.parentElement!);
    expect(
      screen.getByTestId('command-disabled-reason-physical.charge'),
    ).toHaveTextContent('Charge requires running this round');
    fireEvent.click(charge);
    expect(onAction).not.toHaveBeenCalled();
  });
});
