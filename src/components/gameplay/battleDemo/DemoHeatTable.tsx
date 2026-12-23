/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import type { IDemoHeat } from './types';

export function DemoHeatTable({
  rows,
}: {
  rows: readonly IDemoHeat[];
}): React.ReactElement {
  return (
    <table
      aria-label="Heat by unit"
      className="w-full text-right text-[length:min(.875rem,max(13px,4.4cqi))] leading-[1.15] whitespace-nowrap tabular-nums"
    >
      <thead className="text-tactical-text-secondary text-[.9em]">
        <tr>
          <th scope="col" className="text-left">
            Unit
          </th>
          <th scope="col">Start</th>
          <th scope="col">Gain</th>
          <th scope="col">Cooled</th>
          <th scope="col">End</th>
        </tr>
      </thead>
      <tbody className="divide-tactical-border divide-y">
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row" className="py-[1px] text-left font-medium">
              {row.name}
            </th>
            <td>{row.start}</td>
            <td>+{row.generated}</td>
            <td>−{row.cooled}</td>
            <td
              className={
                row.end ? 'text-tactical-warning font-semibold' : undefined
              }
            >
              {row.end}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
