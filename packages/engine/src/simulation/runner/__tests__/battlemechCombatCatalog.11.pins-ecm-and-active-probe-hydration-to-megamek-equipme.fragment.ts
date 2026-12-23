import {
  SPA_CATALOG,
  getSPADefinition,
} from './battlemechCombatCatalog.test-helpers';

it('describes Forward Observer and Sandblaster in both ability tables', () => {
  expect(getSPADefinition('forward_observer')).not.toBeNull();
  expect(SPA_CATALOG.forward_observer).toBeDefined();
  expect(SPA_CATALOG.sandblaster).toMatchObject({
    combatEffect: expect.stringContaining('+4/+3/+2'),
    requiresDesignation: true,
    designationType: 'weapon_type',
  });
  expect(getSPADefinition('sandblaster')).toMatchObject({
    requiresDesignation: true,
    designationType: 'weapon_type',
  });
});
