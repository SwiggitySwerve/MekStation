import type { IAttackPlan } from '@/lib/gameplay/planning/plannedOrders';

export function getAttackPlanFor(
  plan: IAttackPlan,
  activeAttackerId: string | null,
  attackerId: string,
): IAttackPlan | null {
  if (activeAttackerId !== attackerId) return null;
  return plan;
}
