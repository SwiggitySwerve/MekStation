import {
  configurationRegistry,
  MechConfiguration,
  MechLocation,
  QuadVeeMode,
  QUADVEE_MODES,
} from '../MechConfigurationSystem';

const standardLocationIds = [
  MechLocation.HEAD,
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
];
const bipedLimbs = [
  MechLocation.LEFT_ARM,
  MechLocation.RIGHT_ARM,
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
];
const quadLegs = [
  MechLocation.FRONT_LEFT_LEG,
  MechLocation.FRONT_RIGHT_LEG,
  MechLocation.REAR_LEFT_LEG,
  MechLocation.REAR_RIGHT_LEG,
];

describe('configurationRegistry', () => {
  it('falls back to biped locations for an unknown configuration', () => {
    expect(
      configurationRegistry.getValidLocations('unknown' as MechConfiguration),
    ).toEqual([...standardLocationIds, ...bipedLimbs]);
  });

  it.each([
    [MechConfiguration.BIPED, [...standardLocationIds, ...bipedLimbs]],
    [MechConfiguration.LAM, [...standardLocationIds, ...bipedLimbs]],
    [
      MechConfiguration.TRIPOD,
      [...standardLocationIds, ...bipedLimbs, MechLocation.CENTER_LEG],
    ],
    [MechConfiguration.QUAD, [...standardLocationIds, ...quadLegs]],
    [MechConfiguration.QUADVEE, [...standardLocationIds, ...quadLegs]],
  ])('returns the valid locations of %s', (type, locations) => {
    expect(configurationRegistry.getValidLocations(type)).toEqual(locations);
  });

  it('offers the two modes of a QuadVee', () => {
    expect(QUADVEE_MODES.map((m) => [m.mode, m.movementType])).toEqual([
      [QuadVeeMode.MECH, 'ground'],
      [QuadVeeMode.VEHICLE, 'tracked'],
    ]);
  });

  it.each([
    [MechConfiguration.QUAD, true],
    [MechConfiguration.QUADVEE, true],
    [MechConfiguration.BIPED, false],
    [MechConfiguration.LAM, false],
  ])('tells whether %s is a quad', (type, expected) => {
    expect(configurationRegistry.isQuadConfiguration(type)).toBe(expected);
  });

  it.each([
    [MechConfiguration.LAM, 55],
    [MechConfiguration.BIPED, undefined],
    [MechConfiguration.QUAD, undefined],
    [MechConfiguration.TRIPOD, undefined],
    [MechConfiguration.QUADVEE, undefined],
  ])('limits the tonnage of %s to %p', (type, tons) => {
    expect(configurationRegistry.getMaxTonnage(type)).toBe(tons);
  });

  it('maps LAM armor locations for fighter mode', () => {
    const mapping = configurationRegistry.getFighterArmorMapping(
      MechConfiguration.LAM,
    );
    expect(mapping).toBeDefined();
    expect(mapping?.[MechLocation.HEAD]).toBe(MechLocation.NOSE);
    expect(mapping?.[MechLocation.CENTER_TORSO]).toBe(MechLocation.FUSELAGE);
    expect(mapping?.[MechLocation.LEFT_TORSO]).toBe(MechLocation.LEFT_WING);
    expect(mapping?.[MechLocation.RIGHT_TORSO]).toBe(MechLocation.RIGHT_WING);
    expect(mapping?.[MechLocation.LEFT_LEG]).toBe(MechLocation.AFT);
    expect(mapping?.[MechLocation.RIGHT_LEG]).toBe(MechLocation.AFT);
  });
});
