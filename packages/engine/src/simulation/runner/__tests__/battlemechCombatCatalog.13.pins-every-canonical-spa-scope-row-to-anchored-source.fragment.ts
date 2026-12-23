import {
  GAME_INTENT_TYPES,
  GameEventType,
  GamePhase,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  buildUtilityCommands,
  createUnitEjectedEvent,
  ids,
  isKnownLimitation,
  physicalWeaponItems,
} from './battlemechCombatCatalog.test-helpers';

it('tracks ejection as UI-visible with lifecycle event and network intent support', () => {
  const ejectCommand = buildUtilityCommands().find(
    (command) => command.id === 'utility.eject',
  );
  const event = createUnitEjectedEvent(
    'catalog-ejection',
    1,
    1,
    GamePhase.Movement,
    'player-1',
    'player_declared',
  );

  expect(ejectCommand?.commit({} as never).actionId).toBe('eject');
  expect(event.type).toBe(GameEventType.UnitEjected);
  expect(event.payload).toMatchObject({
    unitId: 'player-1',
    reason: 'player_declared',
  });
  expect(GAME_INTENT_TYPES).toContain('eject');
  expect(
    isKnownLimitation({
      invariant: 'combat-ejection',
      severity: 'warning',
      message: 'ejection network intent not implemented',
      context: {},
    }),
  ).toBe(false);
});

it('tracks official physical catalog entries against runtime attack support', () => {
  expect([...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES].sort()).toEqual(
    ids(physicalWeaponItems).filter((id) => id !== 'claws' && id !== 'talons'),
  );
});
