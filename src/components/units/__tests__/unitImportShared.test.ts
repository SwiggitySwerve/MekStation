import {
  innerSphere,
  load,
  save,
} from '@/services/units/unitLoaderService/__tests__/battleArmorSaveIdentity.test-helpers';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';

import type { ImportPayload } from '../unitImportShared';

import { renameImportPayload } from '../unitImportShared';

it.each([
  ['bare', (unit: object) => unit],
  ['enveloped', (unit: object) => ({ formatVersion: '1.0.0', unit })],
])('a renamed %s battle armor design opens under the new name', (_, wrap) => {
  const saved = save(load(innerSphere));
  const payload = renameImportPayload(wrap(saved) as ImportPayload, 'A Copy');
  const unit = (payload.unit ?? payload) as unknown as typeof saved;
  const { chassis } = saved.smallUnitEditor;
  expect(mapBattleArmorDefinitionToState(unit)).toMatchObject({
    chassis,
    model: 'A Copy',
    name: `${chassis} A Copy`,
  });
});
