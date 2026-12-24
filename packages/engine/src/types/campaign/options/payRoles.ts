/**
 * The groups of roles that share one base salary on the Options page: a month's
 * pay in C-bills in MekHQ (e7adc2c6f CampaignOptions.java:149-175), and what a
 * campaign from before these options pays the group's main role.
 */
export const PAY_ROLES = [
  { id: 'MekPilot', label: "'Mech Pilots", monthly: 1500, before: 1500 },
  { id: 'LamPilot', label: 'LAM Pilots', monthly: 2250, before: 1800 },
  { id: 'AeroPilot', label: 'Aerospace Pilots', monthly: 1500, before: 1800 },
  {
    id: 'VehicleCrew',
    label: 'Vehicle And Aircraft Crews',
    monthly: 900,
    before: 1200,
  },
  { id: 'ProtoPilot', label: 'ProtoMech Pilots', monthly: 960, before: 1500 },
  {
    id: 'BattleArmor',
    label: 'Battle Armor Troopers',
    monthly: 960,
    before: 1000,
  },
  { id: 'Soldier', label: 'Infantry Soldiers', monthly: 750, before: 1000 },
  { id: 'VesselCrew', label: 'Ship Crews', monthly: 1000, before: 1000 },
  { id: 'Technician', label: 'Technicians', monthly: 800, before: 1000 },
  { id: 'AsTech', label: 'AsTechs', monthly: 400, before: 600 },
  { id: 'Doctor', label: 'Doctors', monthly: 1500, before: 2000 },
  { id: 'Medic', label: 'Medics', monthly: 400, before: 900 },
  { id: 'Administrator', label: 'Administrators', monthly: 500, before: 800 },
  { id: 'Noble', label: 'Nobles', monthly: 2500, before: 800 },
  { id: 'Dependent', label: 'Dependents', monthly: 50, before: 400 },
  { id: 'Other', label: 'Everyone Else', monthly: 250, before: 600 },
] as const;

export type PayRole = (typeof PAY_ROLES)[number]['id'];
