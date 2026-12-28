/**
 * Two-weapon catalog payloads and fetch replies shared by the equipment
 * registry failure suites.
 */

export interface ControlledResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

export const laserWeapon = {
  id: 'medium-laser',
  name: 'Medium Laser',
  category: 'Energy',
  subType: 'Laser',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 5,
  heat: 3,
  ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
  weight: 1,
  criticalSlots: 1,
  costCBills: 40000,
  battleValue: 46,
  introductionYear: 2470,
};

export const ppcWeapon = {
  id: 'ppc',
  name: 'PPC',
  category: 'Energy',
  subType: 'PPC',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 10,
  heat: 10,
  ranges: { minimum: 3, short: 6, medium: 12, long: 18 },
  weight: 7,
  criticalSlots: 3,
  costCBills: 200000,
  battleValue: 176,
  introductionYear: 2460,
};

export const twoFileIndex = {
  files: {
    weapons: {
      laser: 'weapons/energy-laser.json',
      ppc: 'weapons/energy-ppc.json',
    },
    ammunition: {},
    electronics: {},
    miscellaneous: {},
  },
};

export function okJson(payload: unknown): ControlledResponse {
  return { ok: true, status: 200, json: async () => payload };
}

export function failStatus(status: number): ControlledResponse {
  return { ok: false, status, json: async () => undefined };
}
