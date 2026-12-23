/** Raw unit index rows: two good ones, one of an unknown type, one without a path. */
export const MECH_ROW = {
  id: 'atlas-as7-d',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  techBase: 'INNER_SPHERE',
  year: 2750,
  path: '3-succession-wars/assault/Atlas AS7-D.json',
};

export const VEHICLE_ROW = {
  id: 'demolisher-ii',
  chassis: 'Demolisher II',
  model: 'Heavy Tank',
  tonnage: 100,
  techBase: 'INNER_SPHERE',
  year: 3075,
  unitType: 'Vehicle',
  path: '3-succession-wars/Demolisher II.json',
};

export const INDEX = {
  version: '1.0.0',
  totalUnits: 2,
  units: [MECH_ROW, VEHICLE_ROW],
};

export const BAD_ROW = {
  ...VEHICLE_ROW,
  id: 'bad-row',
  unitType: 'Hovercraft',
  path: 'bad-row.json',
};
export const NO_PATH_ROW = { ...MECH_ROW, id: 'no-path', path: undefined };
