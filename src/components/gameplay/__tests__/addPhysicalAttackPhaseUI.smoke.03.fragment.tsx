import * as H from './addPhysicalAttackPhaseUI.smoke.test-helpers';

const {
  ActuatorType,
  EMPTY_DAMAGE,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PhysicalAttackPreview,
  React,
  buildAttackInput,
  buildFakeInteractiveSession,
  buildSession,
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
describe('usePhysicalAttackPlanStore', () => {
  beforeEach(() => {
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('commitPhysicalAttack updates the authoritative engine session', () => {
    const fakeSession = buildFakeInteractiveSession();
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('defender');
    store.setPhysicalAttackType('kick', 'rightLeg');

    const next = usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: fakeSession,
      attackerId: 'attacker',
      attackerPiloting: 4,
      attackerTonnage: 50,
      targetTonnage: 50,
      hexesMoved: 0,
    });

    expect(next).toBe(fakeSession.getSession());
    const declared = fakeSession
      .getSession()
      .events.find((e) => e.type === GameEventType.PhysicalAttackDeclared);
    expect(declared).toBeDefined();
    const payload = declared!.payload as IPhysicalAttackDeclaredPayload;
    expect(payload).toMatchObject({
      attackerId: 'attacker',
      targetId: 'defender',
      attackType: 'kick',
      limb: 'rightLeg',
    });
  });

  it('commitPhysicalAttack infers run-gated charge legality from attacker movement state', () => {
    const fakeSession = buildFakeInteractiveSession(
      buildSession({ attackerMovementThisTurn: MovementType.Run }),
    );
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('defender');
    store.setPhysicalAttackType('charge');

    const next = usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: fakeSession,
      attackerId: 'attacker',
      attackerPiloting: 4,
      attackerTonnage: 50,
      targetTonnage: 50,
      hexesMoved: 3,
    });

    expect(next).not.toBeNull();
    const declared = next!.events.find(
      (e) => e.type === GameEventType.PhysicalAttackDeclared,
    );
    expect(declared).toBeDefined();
    const payload = declared!.payload as IPhysicalAttackDeclaredPayload;
    expect(payload.attackType).toBe('charge');
  });
});
