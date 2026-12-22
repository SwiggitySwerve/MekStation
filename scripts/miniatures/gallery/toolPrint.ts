/**
 * A contact-verified tool is one physical instance at a grip. It is never
 * a ranged weapon and cannot satisfy an unrelated "missing style" entry.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IPairedPrint } from './pairedPrint';
import type { IGalleryRoster } from './rosters';

import { armToolPlan, pairedArmTools } from './armTools';
import { heldToolPlan, pairedHeldTool } from './heldTool';
import { pairPrint } from './pairedPrint';
import { rosterStatus } from './rosters';
import { complementaryTools, pairedWristKind } from './toolPair';

export function rosterWithGrip(
  roster: IGalleryRoster,
  primary: IHeldTool,
  second?: IHeldTool,
): IGalleryRoster {
  if (
    roster.heldTool ||
    roster.secondTool ||
    (second
      ? !complementaryTools(primary, second)
      : pairedWristKind(primary.equipmentId))
  )
    return roster;
  let warnings = roster.warnings;
  for (const tool of second ? [primary, second] : [primary]) {
    const matches = roster.loadout.filter(
      (m) => m.instanceId === tool.instanceId,
    );
    const [item] = matches;
    if (
      matches.length !== 1 ||
      item.equipmentId !== tool.equipmentId ||
      item.location !== tool.location ||
      item.isRearMounted !== false ||
      roster.unresolved.includes(tool.instanceId)
    )
      return roster;
    const warning = 'missing-style:' + tool.instanceId;
    const next = warnings.filter((w) => w !== warning);
    if (next.length + 1 !== warnings.length) return roster;
    warnings = next;
  }
  return {
    ...roster,
    warnings,
    heldTool: primary.instanceId,
    ...(second ? { secondTool: second.instanceId } : {}),
  };
}

/** Remove a held weapon before fitting the arm. If either hand loses
 * support after ranged stripping, discard the whole attempt and let the
 * caller inspect the untouched print with its original warnings. */
export function pairToolPrint(
  input: IHeldToolInput & Parameters<typeof pairPrint>[0],
): IPairedPrint | undefined {
  if (
    !input.identified ||
    !input.roster.warnings.some((w) => w.startsWith('missing-style:'))
  )
    return;
  const held = pairedHeldTool(input);
  if (!held) {
    const arms = pairedArmTools(input);
    if (!arms) return;
    const roster = rosterWithGrip(input.roster, ...arms.studio.tools);
    if (
      !roster.secondTool ||
      !complementaryTools(...arms.board.tools) ||
      arms.board.tools.some(
        (tool, i) => tool.instanceId !== arms.studio.tools[i].instanceId,
      )
    )
      return;
    const { studio, board, previewRoster } = pairPrint({
      ...input,
      studio: arms.studio.body,
      board: arms.board.body,
      roster,
      status: rosterStatus(roster, false),
    });
    if (previewRoster) return;
    const high = armToolPlan(
      arms.studio,
      studio.strip,
      input.geometry,
      studio.cutPlan,
    );
    const low =
      high &&
      armToolPlan(arms.board, board.strip, input.geometry, board.cutPlan);
    if (!high || !low) return;
    return {
      studio: {
        ...studio,
        original: input.studio,
        cutPlan: high,
        heldTool: arms.studio.tools[0],
        secondTool: arms.studio.tools[1],
      },
      board: {
        ...board,
        original: input.board,
        cutPlan: low,
        heldTool: arms.board.tools[0],
        secondTool: arms.board.tools[1],
      },
    };
  }
  const roster = rosterWithGrip(input.roster, held.studio);
  if (!roster.heldTool) return;
  const { studio, board, previewRoster } = pairPrint({
    ...input,
    studio: held.studio.body,
    board: held.board.body,
    roster,
    status: rosterStatus(roster, false),
  });
  if (previewRoster) return;
  const high = heldToolPlan(
    held.studio,
    studio.strip,
    input.geometry,
    studio.cutPlan,
  );
  const low =
    high &&
    heldToolPlan(held.board, board.strip, input.geometry, board.cutPlan);
  if (!high || !low) return;
  return {
    studio: {
      ...studio,
      original: input.studio,
      cutPlan: high,
      heldTool: held.studio,
    },
    board: {
      ...board,
      original: input.board,
      cutPlan: low,
      heldTool: held.board,
    },
  };
}
