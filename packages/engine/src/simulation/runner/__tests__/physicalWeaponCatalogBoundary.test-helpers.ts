export const MODIFIER_ONLY_PHYSICAL_WEAPON_IDS = ['claws', 'talons'] as const;

/**
 * Weapons units mount as critical slots that the official physical catalog
 * does not list: industrial tools, the chain whip and an active vibroblade.
 */
export const SLOT_ONLY_PHYSICAL_ATTACK_TYPES = [
  'backhoe',
  'chainsaw',
  'dual-saw',
  'combine',
  'mining-drill',
  'pile-driver',
  'rock-cutter',
  'spot-welder',
  'chain-whip',
  'vibroblade',
] as const;
