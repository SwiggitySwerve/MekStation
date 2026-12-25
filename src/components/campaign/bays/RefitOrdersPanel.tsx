import React, { useId, useState } from 'react';

import type { IRefitWait } from '@/lib/campaign/refit/refitDelivery';
import type { IRefitOrder } from '@/types/campaign/Refit';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { refitClassLabel } from '@/lib/campaign/refit/refitClass';
import {
  getConflictingRefitUnitIds,
  getOpenRefitOrders,
  hasRefitWorkStarted,
} from '@/lib/campaign/refit/refitPipeline';
import { formatCBills } from '@/types/campaign/Money';

interface RefitOrdersPanelProps {
  readonly orders: readonly IRefitOrder[];
  /** Each roster unit's name, by unit id. */
  readonly unitNames?: ReadonlyMap<string, string>;
  /** The name of each running order's technician, by order id. */
  readonly technicianNames?: ReadonlyMap<string, string>;
  readonly readOnly?: boolean;
  /** The ordered parts an order waits for before work. */
  readonly waitFor?: (orderId: string) => IRefitWait | undefined;
  /** C-bills that come back when an order paid at this price is cancelled. */
  readonly refundOf: (paid: number) => number;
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

/** What cancelling the order returns, in words. */
function whatComesBack(
  order: IRefitOrder,
  refundOf: RefitOrdersPanelProps['refundOf'],
): string {
  const { price, storedParts } = order;
  if (hasRefitWorkStarted(order)) return 'No refund: work has started.';
  const money = price ? `Refund: ${formatCBills(refundOf(price))}` : '';
  if (!storedParts) return money;
  return money
    ? `${money} and the parts from stores`
    : 'The parts from stores come back.';
}

/** Display refit history without owning campaign mutations or rules. */
export function RefitOrdersPanel({
  orders,
  unitNames,
  technicianNames,
  readOnly = false,
  waitFor,
  refundOf,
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
          {openOrders.map((order) => {
            const wait = waitFor?.(order.id);
            const technician = technicianNames?.get(order.id);
            return (
              <CampaignRow
                key={order.id}
                data-testid={`refit-order-${order.id}`}
                title={
                  unitNames?.get(order.unitId) ?? 'Unit no longer on the roster'
                }
                facts={
                  <>
                    <span>
                      {order.status === 'proposed'
                        ? 'Proposed'
                        : wait
                          ? 'Waiting For Parts'
                          : 'In Progress'}
                    </span>
                    <span>{refitClassLabel(order.refitClass)}</span>
                    {technician && <span>Technician: {technician}</span>}
                    <CampaignFact icon="clock" word="Time">
                      {order.hoursCompleted}/{order.estimatedHours}h
                    </CampaignFact>
                  </>
                }
                actions={
                  <>
                    {order.price || order.storedParts ? (
                      <span
                        id={`${noteId}-${order.id}`}
                        className="text-text-theme-secondary text-sm"
                      >
                        {whatComesBack(order, refundOf)}
                      </span>
                    ) : null}
                    <Button
                      type="button"
                      variant="danger"
                      disabled={
                        readOnly || busy || operation.status === 'error'
                      }
                      aria-describedby={
                        [
                          (order.price || order.storedParts) &&
                            `${noteId}-${order.id}`,
                          readOnly
                            ? noteId
                            : operation.status === 'error' && errorId,
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                      onClick={() => void cancel(order.id)}
                    >
                      Cancel Refit
                    </Button>
                  </>
                }
              >
                {wait && (
                  <p className="text-text-theme-primary mt-1 text-sm">
                    Waiting for {wait.parts.join(', ')}.{' '}
                    {wait.arrivesOn
                      ? `Everything arrives by ${formatCampaignDate(wait.arrivesOn)}.`
                      : 'Not all of it has been found yet.'}
                  </p>
                )}
                {order.failedCheck && (
                  <p className="text-text-theme-primary mt-1 text-sm">
                    The technician’s roll failed, so the work started over. It
                    needs no second roll.
                  </p>
                )}
                {conflicts.has(order.unitId) && (
                  <p className="text-text-theme-primary mt-1 text-sm">
                    Multiple open refits pause this unit until only one remains.
                  </p>
                )}
              </CampaignRow>
            );
          })}
        </ul>
      </div>
    </CampaignPanel>
  );
}
