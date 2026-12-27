/** A 50-ton 'Mech with a 200 fusion engine and standard everything. */
export const fiftyTonMek = {
  engine: { type: 'FUSION', rating: 200 },
  tonnage: 50,
  techBase: 'INNER_SPHERE',
  unitType: 'BattleMech',
  structure: { type: 'STANDARD' },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  movement: { walk: 4, jump: 0 },
  armor: { type: 'STANDARD', allocation: {} },
  criticalSlots: {},
  equipment: [],
};
