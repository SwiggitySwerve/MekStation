/**
 * The one predicate that decides whether a movement rejection could disclose
 * a hidden occupant (fog-of-war spec, Event Redaction Rules). The P2P
 * translator and the live event log both read it.
 *
 * @spec openspec/specs/fog-of-war/spec.md
 */
import { describe, expect, it } from '@jest/globals';

import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { isOccupancyDisclosingMovementRejection } from '../movementRejectionDisclosure';

type Reason = IMovementInvalidPayload['reason'];

describe('isOccupancyDisclosingMovementRejection', () => {
  it.each<[Reason]>([['DestinationOccupied'], ['NoLegalPath']])(
    'flags %s whatever the details say',
    (reason) => {
      expect(isOccupancyDisclosingMovementRejection(reason, undefined)).toBe(
        true,
      );
      expect(isOccupancyDisclosingMovementRejection(reason, 'Blocked')).toBe(
        true,
      );
    },
  );

  it('flags any reason whose details mention an occupied hex, in any case', () => {
    expect(
      isOccupancyDisclosingMovementRejection(
        'InvalidPath',
        'Committed movement path passes through OCCUPIED hex (0, 2)',
      ),
    ).toBe(true);
    expect(
      isOccupancyDisclosingMovementRejection(
        undefined,
        'Destination hex is occupied',
      ),
    ).toBe(true);
  });

  it.each<[Reason, string | undefined]>([
    ['InsufficientMP', 'Insufficient MP: needs 7, has 5'],
    ['TerrainBlocked', 'Water is impassable for this unit'],
    ['UnitImmobile', undefined],
    [
      'InvalidPath',
      'Committed ground movement path contains a non-adjacent step',
    ],
  ])('leaves %s alone', (reason, details) => {
    expect(isOccupancyDisclosingMovementRejection(reason, details)).toBe(false);
  });

  it('treats missing reason and details as non-disclosing', () => {
    expect(isOccupancyDisclosingMovementRejection(undefined, undefined)).toBe(
      false,
    );
  });
});
