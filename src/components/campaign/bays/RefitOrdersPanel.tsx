import React, { useId, useState } from 'react';

import type { IRefitOrder } from '@/types/campaign/Refit';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, Notice } from '@/components/ui';
import {
  getConflictingRefitUnitIds,
  getOpenRefitOrders,
} from '@/lib/campaign/refit/refitPipeline';

interface RefitOrdersPanelProps {
  readonly orders: readonly IRefitOrder[];
  /** Each roster unit's name, by unit id. */
  readonly unitNames?: ReadonlyMap<string, string>;
  readonly readOnly?: boolean;
  /** Resolves successfully only after the campaign save is acknowledged. */
  readonly onCancel: (
    orderId: string,
  ) => Promise<{ readonly applied: boolean; readonly reason?: string }>;
}

type CancellationState =
  | { readonly status: 'idle' | 'saved' }
  | { readonly status: 'saving'; readonly orderId: string }
  | {
      readonly status: 'error';
      readonly orderId: string;
      readonly message: string;
    };

/** Display refit history without owning campaign mutations or rules. */
export function RefitOrdersPanel({
  orders,
  unitNames,
  readOnly = false,
  onCancel,
}: RefitOrdersPanelProps): React.ReactElement {
  const [operation, setOperation] = useState<CancellationState>({
    status: 'idle',
  });
  const openOrders = getOpenRefitOrders(orders);
  const conflicts = getConflictingRefitUnitIds(orders);
  const busy = operation.status === 'saving';
  const noteId = useId();
  const errorId = useId();

  const cancel = async (orderId: string) => {
    if (readOnly || busy) return;
    setOperation({ status: 'saving', orderId });
    try {
      const result = await onCancel(orderId);
      setOperation(
        result.applied
          ? { status: 'saved' }
          : {
              status: 'error',
              orderId,
              message: result.reason ?? 'Refit cancellation was not saved.',
            },
      );
    } catch (error) {
      setOperation({
        status: 'error',
        orderId,
        message:
          error instanceof Error
            ? error.message
            : 'Refit cancellation was not saved.',
      });
    }
  };

  return (
    <CampaignPanel
      title="Refit Orders"
      className="mt-4"
      note={
        readOnly && <p id={noteId}>Only the host can cancel refit orders.</p>
      }
    >
      <div className="space-y-2">
        {operation.status === 'saved' && (
          <Notice tone="success">Refit cancellation saved.</Notice>
        )}
        {operation.status === 'error' && (
          <Notice
            action={
              <Button
                type="button"
                disabled={readOnly}
                onClick={() => void cancel(operation.orderId)}
              >
                Retry Save
              </Button>
            }
          >
            <span id={errorId}>{operation.message}</span>
          </Notice>
        )}
        {openOrders.length === 0 && (
          <div className="text-text-theme-secondary text-sm">
            <p>No open refit orders.</p>
            {!readOnly && <p>Press Refit on a unit to order one.</p>}
          </div>
        )}
        <ul className="space-y-2">
          {openOrders.map((order) => (
            <CampaignRow
              key={order.id}
              data-testid={`refit-order-${order.id}`}
              title={
                unitNames?.get(order.unitId) ?? 'Unit no longer on the roster'
              }
              facts={
                <>
                  <span>
                    {order.status === 'proposed' ? 'Proposed' : 'In Progress'}
                  </span>
                  <CampaignFact icon="clock" word="Time">
                    {order.hoursCompleted}/{order.estimatedHours}h
                  </CampaignFact>
                </>
              }
              actions={
                <Button
                  type="button"
                  variant="danger"
                  disabled={readOnly || busy || operation.status === 'error'}
                  aria-describedby={
                    readOnly
                      ? noteId
                      : operation.status === 'error'
                        ? errorId
                        : undefined
                  }
                  onClick={() => void cancel(order.id)}
                >
                  Cancel Refit
                </Button>
              }
            >
              {conflicts.has(order.unitId) && (
                <p className="text-text-theme-primary mt-1 text-sm">
                  Multiple open refits pause this unit until only one remains.
                </p>
              )}
            </CampaignRow>
          ))}
        </ul>
      </div>
    </CampaignPanel>
  );
}
