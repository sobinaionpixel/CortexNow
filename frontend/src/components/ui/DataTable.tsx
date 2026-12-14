import type { Key, ReactNode } from "react";

export interface DataTableColumn<T> {
  label: string;
  render: (row: T) => ReactNode;
  align?: "left" | "right";
}

export function DataTable<T>({
  rows,
  columns,
  empty,
  rowKey,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  empty: string;
  rowKey?: (row: T, index: number) => Key;
}) {
  if (rows.length === 0) {
    return <p className="py-4 text-center text-sm text-zinc-400">{empty}</p>;
  }
  return (
    <table className="w-full text-sm" style={{ borderCollapse: "separate", borderSpacing: 0 }}>
      <thead>
        <tr className="text-left text-zinc-500">
          {columns.map((col) => (
            <th
              key={col.label}
              className={`whitespace-nowrap px-3 py-1 font-medium first:pl-0 last:pr-0 ${col.align === "right" ? "text-right" : ""}`}
            >
              {col.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, idx) => (
          <tr key={rowKey ? rowKey(row, idx) : idx} className="border-t border-zinc-100">
            {columns.map((col) => (
              <td
                key={col.label}
                className={`px-3 py-2 text-zinc-700 first:pl-0 last:pr-0 ${col.align === "right" ? "text-right" : ""}`}
              >
                {col.render(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
