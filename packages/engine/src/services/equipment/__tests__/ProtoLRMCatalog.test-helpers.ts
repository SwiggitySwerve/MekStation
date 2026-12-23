import { readJsonFile } from '@/services/equipment/EquipmentFileReader';

import lrmCatalog from '../../../../../../public/data/equipment/official/weapons/missile-lrm.json';

/** Serves only the committed LRM rack file through the mocked file reader. */
export function serveLrmCatalog() {
  jest.mocked(readJsonFile).mockImplementation(async (file) => {
    if (file === 'index.json')
      return {
        files: {
          weapons: { lrm: 'weapons/missile-lrm.json' },
          ammunition: {},
          electronics: {},
          miscellaneous: {},
        },
      };
    if (file === 'weapons/missile-lrm.json') return lrmCatalog;
    return null;
  });
}
