import * as H from './addPhysicalAttackPhaseUI.smoke.test-helpers';

const {
  ActuatorType,
  EMPTY_DAMAGE,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PhysicalAttackPreview,
  PhysicalAttackTypePicker,
  React,
  buildAttackInput,
  fireEvent,
  render,
  screen,
  usePhysicalAttackPlanStore,
  withActuator,
} = H;

type IComponentDamageState = H.IComponentDamageState;
type IGameSession = H.IGameSession;
type IINarcPodState = H.IINarcPodState;
type IPhysicalAttackDeclaredPayload = H.IPhysicalAttackDeclaredPayload;
type IPhysicalAttackInput = H.IPhysicalAttackInput;
type InteractiveSession = H.InteractiveSession;
type PhysicalAttackType = H.PhysicalAttackType;
describe('PhysicalAttackPreview', () => {
  function renderPreview(
    attackInput: IPhysicalAttackInput,
    extra: Partial<Parameters<typeof PhysicalAttackPreview>[0]> = {},
  ) {
    const onDeclare = jest.fn();
    const onClose = jest.fn();
    render(
      <PhysicalAttackPreview
        attackInput={attackInput}
        onDeclare={onDeclare}
        onClose={onClose}
        {...extra}
      />,
    );
    return { onDeclare, onClose };
  }

  it('is an inline labelled region, never a dialog, and sends nothing on render', () => {
    const { onDeclare, onClose } = renderPreview(buildAttackInput('punch'), {
      targetName: 'Atlas',
    });
    const preview = screen.getByRole('region', {
      name: 'Physical attack preview',
    });
    expect(preview).toBe(screen.getByTestId('physical-attack-preview'));
    expect(preview).not.toHaveAttribute('aria-modal');
    expect(preview).not.toHaveClass('fixed');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(preview).toHaveTextContent('Target: Atlas');
    expect(onDeclare).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows TN + probability + expected damage for an allowed punch', () => {
    renderPreview(buildAttackInput('punch'));
    expect(screen.getByTestId('physical-forecast-tn')).toHaveTextContent(
      /TN \d/,
    );
    expect(screen.getByTestId('physical-forecast-prob')).toHaveTextContent(
      /%$/,
    );
    expect(screen.getByTestId('physical-forecast-damage')).toBeInTheDocument();
    expect(screen.getByTestId('physical-forecast-hit-table')).toHaveTextContent(
      /Punch table/,
    );
  });

  it('reports hit chance from the shared 2d6 table', () => {
    renderPreview(buildAttackInput('punch'));
    const tn = Number(
      /TN (\d+)\+/.exec(
        screen.getByTestId('physical-forecast-tn').textContent ?? '',
      )?.[1],
    );
    expect(screen.getByTestId('physical-forecast-prob')).toHaveTextContent(
      `${H.getTwoD6HitProbability(tn)}%`,
    );
  });

  it('renders the kick hit-table label for kicks', () => {
    renderPreview(buildAttackInput('kick'));
    expect(screen.getByTestId('physical-forecast-hit-table')).toHaveTextContent(
      /Kick table/,
    );
  });

  it('shows the normal table and only total self-damage for a charge', () => {
    renderPreview(
      buildAttackInput('charge', { hexesMoved: 5, targetTonnage: 70 }),
    );
    expect(screen.getByTestId('physical-forecast-hit-table')).toHaveTextContent(
      /Normal table.*2d6/,
    );
    expect(
      screen.getByTestId('physical-forecast-self-damage'),
    ).toHaveTextContent(/7 damage to attacker/);
    expect(screen.queryByTestId('physical-forecast-leg-damage')).toBeNull();
  });

  it('shows the restriction reason and blocks Declare when the attack is blocked', () => {
    const { onDeclare } = renderPreview(
      buildAttackInput('punch', {
        componentDamage: withActuator(ActuatorType.SHOULDER),
      }),
    );
    expect(
      screen.getByTestId('physical-forecast-restriction'),
    ).toHaveTextContent(/shoulder/i);
    const declare = screen.getByTestId('physical-forecast-confirm-button');
    expect(declare).toBeDisabled();
    fireEvent.click(declare);
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('fires onDeclare once per press of Declare, and only then', () => {
    const { onDeclare, onClose } = renderPreview(buildAttackInput('punch'));
    const declare = screen.getByTestId('physical-forecast-confirm-button');
    expect(declare).toHaveTextContent('Declare Punch');
    fireEvent.click(declare);
    expect(onDeclare).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('fires onClose from the Close control and from Escape inside the preview', () => {
    const { onDeclare, onClose } = renderPreview(buildAttackInput('punch'));
    const close = screen.getByTestId('physical-forecast-back-button');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(close, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(close, { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('leaves Escape alone when focus is outside the preview', () => {
    const { onClose } = renderPreview(buildAttackInput('punch'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('hides the Zweihander declaration toggle by default', () => {
    renderPreview(buildAttackInput('punch'));
    expect(
      screen.queryByTestId('physical-forecast-zweihander-toggle'),
    ).not.toBeInTheDocument();
  });

  it('surfaces the two-handed Zweihander declaration toggle when enabled', () => {
    const onChange = jest.fn();
    const { onDeclare } = renderPreview(buildAttackInput('punch'), {
      showZweihanderToggle: true,
      zweihanderTwoHanded: false,
      onZweihanderTwoHandedChange: onChange,
    });
    const toggle = screen.getByTestId('physical-forecast-zweihander-toggle');
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    expect(onChange).toHaveBeenCalledWith(true);
    expect(onDeclare).not.toHaveBeenCalled();
  });
});
