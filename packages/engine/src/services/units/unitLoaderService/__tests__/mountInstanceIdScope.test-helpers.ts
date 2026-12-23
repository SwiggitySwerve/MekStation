import atae70 from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Uni ATAE-70 ArtilleryMech.json';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

export const loadState = () =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(atae70 as Parameters<typeof parseUnit>[0]),
    true,
  );
