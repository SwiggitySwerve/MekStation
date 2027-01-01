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

it('fits the assigned alternate only when chosen automatically', () => {
  const id = 'preta-c-prt-od-luminos';
  const alternate = 'preta-l4r4-original';
  expect(fittedBody(id)?.asset.id).toBe(alternate);
  expect(fittedBody(id, 'retired-print')?.asset.id).toBe(alternate);
  expect(fittedBody(id, alternate)).toBeUndefined();
  expect(fittedBody(id, 'preta-original')).toBeUndefined();
});

it('names exactly the bodies which have points', () => {
  expect(armedBodies.length).toBeGreaterThanOrEqual(3);
  expect(armedBodies).toEqual(WEAPON_FITTINGS.bodies.map((b) => b.id));
});

it('loads the points of a body only when that body is drawn', async () => {
  await jest.isolateModulesAsync(async () => {
    const manifest = '../../../../../public/miniature-weapons/manifest.json';
    const shapes = jest.fn(() => ({ shapes: [], bodies: [] }));
    const marauder = jest.fn(() => ({ id: 'marauder-original', seats: [] }));
    const archer = jest.fn(() => ({ id: 'archer-original', seats: [] }));
    jest.doMock(manifest, shapes);
    jest.doMock('../points/marauder-original.json', marauder);
    jest.doMock('../points/archer-original.json', archer);
    // What the pages load which name a miniature, and those which draw one.
    require('../../miniatureAssets/AppearanceSelect');
    require('../../miniatureWorkshop/EditedMiniature');
    require('../../miniatureWorkshop/ModelComparison');
    require('../../battleMiniatures/loadBattleParts');
    expect(shapes).not.toHaveBeenCalled();
    // The files are mocked under the names the code uses.
    const { loadFitter } = require('../fitter') as typeof import('../fitter');
    await loadFitter('marauder-original');
    expect(shapes).toHaveBeenCalled();
    expect(marauder).toHaveBeenCalled();
    expect(archer).not.toHaveBeenCalled();
    jest.dontMock(manifest);
    jest.dontMock('../points/marauder-original.json');
    jest.dontMock('../points/archer-original.json');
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
