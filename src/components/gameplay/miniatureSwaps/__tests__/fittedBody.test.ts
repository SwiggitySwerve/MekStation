/** @spec docs/miniature-weapon-mounts.md */
import { armMountTrial, stockModel } from '../../miniatureAssets/catalog';
import { fittedBody } from '../fittedBody';
import { bodySeats, WEAPON_FITTINGS } from '../fittings';

const design = 'marauder-mad-3r';

it('arms the automatic body of every design whose body has points', () => {
  for (const id of [design, 'warhammer-whm-6r', 'archer-arc-2r']) {
    const found = fittedBody(id);
    expect(found?.asset).toBe(stockModel(id));
    expect(found?.asset.unarmed).toBe(true);
    expect(found?.seats).toBe(bodySeats(found!.asset.id));
    expect(found?.designId).toBe(id);
  }
  expect(WEAPON_FITTINGS.bodies.length).toBeGreaterThanOrEqual(3);
});

it('leaves an explicit choice as it is, the body without guns included', () => {
  expect(fittedBody(design, 'marauder-original')).toBeUndefined();
  expect(fittedBody(design, 'marauder-leaning')).toBeUndefined();
  const wasp = 'wasp-wsp-3s';
  expect(fittedBody(wasp, armMountTrial(wasp)!.id)).toBeUndefined();
});

it('reads a retired choice as Automatic', () => {
  expect(fittedBody(design, 'fitted')?.asset.id).toBe('marauder-original');
});

it('has nothing for an unknown body or another weight', () => {
  expect(bodySeats('no-such-body')).toBeUndefined();
  expect(fittedBody(design, undefined, 70)).toBeUndefined();
  expect(fittedBody('no-such-design')).toBeUndefined();
});
