/** The movement planning hook of a game page that plans no movement. */
export function movementPlanningMock() {
  return {
    useGameMovementPlanning: () => ({
      isPlayerControlled: false,
      handleHexClick: jest.fn(),
      resolveMovementHover: () => ({
        movementRange: [],
        hoverMovementInfo: undefined,
        highlightPath: [],
        hoverMpCost: undefined,
        hoverUnreachable: false,
      }),
      mpLegend: undefined,
      handleMovementModeSelect: jest.fn(),
      effectiveMovementMps: null,
      capability: null,
    }),
  };
}
