import { getSPADefinition } from './battlemechCombatCatalog.test-helpers';

it('describes Forward Observer and Sandblaster in the ability catalog', () => {
  expect(getSPADefinition('forward_observer')).not.toBeNull();
  expect(getSPADefinition('sandblaster')).toMatchObject({
    description: expect.stringContaining('+4/+3/+2'),
    requiresDesignation: true,
    designationType: 'weapon_type',
  });
});
