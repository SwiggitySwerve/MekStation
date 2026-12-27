/** The adapted unit the encounter suites get back for any unit reference. */
export async function stubAdaptUnit(
  unitRef: string,
  options?: { side?: unknown },
) {
  return {
    id: unitRef,
    side: options?.side,
    position: { q: 0, r: 0 },
    facing: 0,
    heat: 0,
    movementThisTurn: 'stationary',
    hexesMovedThisTurn: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    armor: { head: 9, center_torso: 20 },
    structure: { head: 3, center_torso: 10 },
    startingInternalStructure: { head: 3, center_torso: 10 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: 'pending',
    tonnage: 50,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}
