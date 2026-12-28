import * as combatScenario from './tactical-map.combat-scenarios.test-context';

type CommittedAttack = ReturnType<
  typeof combatScenario.applyInteractiveSessionAttack
>;

/** No declaration and no lock; the first refusal carries `expected`. */
export function expectRefusedAttack(
  result: CommittedAttack,
  expected: Partial<combatScenario.IAttackInvalidPayload>,
): void {
  expect(
    result.events.some(
      (event) => event.type === combatScenario.GameEventType.AttackDeclared,
    ),
  ).toBe(false);
  expect(
    result.events.some(
      (event) => event.type === combatScenario.GameEventType.AttackLocked,
    ),
  ).toBe(false);

  const invalid = result.events.find(
    (event) => event.type === combatScenario.GameEventType.AttackInvalid,
  );
  expect(invalid).toBeDefined();
  expect(
    invalid!.payload as combatScenario.IAttackInvalidPayload,
  ).toMatchObject(expected);
}

/** No refusal; returns the first declaration's payload. */
export function expectDeclaredAttack(
  result: CommittedAttack,
): combatScenario.IAttackDeclaredPayload {
  expect(
    result.events.some(
      (event) => event.type === combatScenario.GameEventType.AttackInvalid,
    ),
  ).toBe(false);
  const declared = result.events.find(
    (event) => event.type === combatScenario.GameEventType.AttackDeclared,
  );
  expect(declared).toBeDefined();
  return declared!.payload as combatScenario.IAttackDeclaredPayload;
}

/** `expectDeclaredAttack`, and the attack was also locked. */
export function expectLockedAttack(
  result: CommittedAttack,
): combatScenario.IAttackDeclaredPayload {
  expect(
    result.events.some(
      (event) => event.type === combatScenario.GameEventType.AttackLocked,
    ),
  ).toBe(true);
  return expectDeclaredAttack(result);
}
