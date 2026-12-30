/** @spec docs/miniature-weapon-mounts.md */
import { armMountTrial, stockModel } from '../../miniatureAssets/catalog';
import armedBodies from '../armedBodies.json';
import { fittedBody } from '../fittedBody';
import { WEAPON_FITTINGS } from '../fittings';

const design = 'marauder-mad-3r';

it('arms the automatic body of every design whose body has points', () => {
  for (const id of [design, 'warhammer-whm-6r', 'archer-arc-2r']) {
    const found = fittedBody(id);
    expect(found?.asset).toBe(stockModel(id));
    expect(found?.asset.unarmed).toBe(true);
    expect(found?.designId).toBe(id);
  }
});

it('names exactly the bodies which have points', () => {
  expect(armedBodies.length).toBeGreaterThanOrEqual(3);
  expect(armedBodies).toEqual(WEAPON_FITTINGS.bodies.map((b) => b.id));
});

it('needs no points to say which designs carry their weapons', () => {
  jest.isolateModules(() => {
    const points = jest.fn(() => ({ shapes: [], bodies: [] }));
    jest.doMock(
      '../../../../../public/miniature-weapons/manifest.json',
      points,
    );
    // What the pages load which name a miniature, and those which draw one.
    require('../../miniatureAssets/AppearanceSelect');
    require('../../miniatureWorkshop/EditedMiniature');
    require('../../miniatureWorkshop/ModelComparison');
    require('../../battleMiniatures/loadBattleParts');
    expect(points).not.toHaveBeenCalled();
    // The file is mocked under the name the code uses.
    require('../fitBody');
    expect(points).toHaveBeenCalled();
    jest.dontMock('../../../../../public/miniature-weapons/manifest.json');
  });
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
  expect(fittedBody(design, undefined, 70)).toBeUndefined();
  expect(fittedBody('no-such-design')).toBeUndefined();
});
