import { renderHook, waitFor } from '@testing-library/react';

import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { assignedDesignVerdictFor } from '@/lib/campaign/readiness/assignedDesignVerdict';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { useAssignedDesignAdmissions } from '@/lib/campaign/readiness/useAssignedDesignAdmissions';

const fetchAssignedDesign = jest.fn<
  Promise<AssignedDesignResult>,
  [string, unknown]
>();

jest.mock('@/services/campaignPersistence/fetchAssignedDesign', () => ({
  fetchAssignedDesign: (campaignId: string, unit: unknown) =>
    fetchAssignedDesign(campaignId, unit),
}));

const catalog = readyCanonicalCatalog(['atlas-as7-d'], ['custom-live']);

function unit(
  unitId: string,
  unitRef: string,
  unitSource: 'canonical' | 'custom',
): IRosterUnitProjection {
  return {
    unitId,
    unitName: unitId,
    chassisVariant: 'AS7-D',
    unitRef,
    unitSource,
    readiness: 'Ready',
  };
}

const listed = unit('u-listed', 'atlas-as7-d', 'canonical');
const listedCustom = unit('u-live', 'custom-live', 'custom');
const retired = unit('u-retired', 'retired-atlas', 'canonical');

describe('useAssignedDesignAdmissions', () => {
  beforeEach(() => {
    fetchAssignedDesign.mockReset();
  });

  it('reads only catalog misses and holds them pending until the copy arrives', async () => {
    fetchAssignedDesign.mockResolvedValue({ kind: 'unbound' });
    const units = [listed, listedCustom, retired];
    const { result } = renderHook(() =>
      useAssignedDesignAdmissions('campaign-1', units, catalog),
    );

    expect(
      assignedDesignVerdictFor(result.current, 'campaign-1', retired),
    ).toEqual({ kind: 'pending' });
    await waitFor(() => {
      expect(
        assignedDesignVerdictFor(result.current, 'campaign-1', retired),
      ).toBeUndefined();
    });
    expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
    expect(fetchAssignedDesign).toHaveBeenCalledWith('campaign-1', {
      unitId: 'u-retired',
      unitRef: 'retired-atlas',
      unitSource: 'canonical',
      sourceVersion: undefined,
    });
  });

  it('reads nothing while the catalog loads or without a campaign', () => {
    const units = [retired];
    const loading = renderHook(() =>
      useAssignedDesignAdmissions('campaign-1', units, { status: 'loading' }),
    );
    const noCampaign = renderHook(() =>
      useAssignedDesignAdmissions(undefined, units, catalog),
    );

    expect(loading.result.current).toBeUndefined();
    expect(noCampaign.result.current).toBeUndefined();
    expect(fetchAssignedDesign).not.toHaveBeenCalled();
  });

  it('does not reread when the same identities rerender', async () => {
    fetchAssignedDesign.mockResolvedValue({ kind: 'unbound' });
    const { result, rerender } = renderHook(
      ({ units }: { units: readonly IRosterUnitProjection[] }) =>
        useAssignedDesignAdmissions('campaign-1', units, catalog),
      { initialProps: { units: [retired] } },
    );
    await waitFor(() => {
      expect(
        assignedDesignVerdictFor(result.current, 'campaign-1', retired),
      ).toBeUndefined();
    });
    const settled = result.current;

    rerender({ units: [{ ...retired }] });

    expect(result.current).toBe(settled);
    expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
  });
});
