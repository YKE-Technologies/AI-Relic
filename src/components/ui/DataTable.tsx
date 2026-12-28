import type { ReactNode } from "react";

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  align?: "left" | "right" | "center";
  sortable?: boolean;
  className?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  selectedKey?: string | null;
  onRowClick?: (row: T) => void;
  sortKey?: string | null;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
  emptyState?: ReactNode;
  className?: string;
}

const ALIGN_CLS = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
} as const;

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  selectedKey = null,
  onRowClick,
  sortKey = null,
  sortDir = "asc",
  onSort,
  emptyState = "No rows to display.",
  className = "",
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return (
      <div className={`relic-empty text-body-sm text-ink-secondary ${className}`.trim()}>
        {emptyState}
      </div>
    );
  }

  return (
    <div
      className={`relic-manifest-wrap overflow-x-auto rounded-lg border border-hairline bg-surface-panel ${className}`.trim()}
    >
      <table className="relic-manifest-table w-full border-collapse text-body-sm">
        <thead className="sticky top-0 z-[var(--z-sticky)] bg-surface-panel border-b border-hairline">
          <tr>
            {columns.map((col) => {
              const isSorted = sortKey === col.key;
              const align = ALIGN_CLS[col.align ?? "left"];
              return (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-3 py-2 text-caption font-mono-tabular uppercase tracking-[0.08em] text-ink-tertiary font-semibold ${align} ${col.className ?? ""}`.trim()}
                >
                  {col.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>{col.header}</span>
                      {isSorted && (
                        <span aria-hidden="true" className="text-accent">
                          {sortDir === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/70">
          {rows.map((row, index) => {
            const key = rowKey(row, index);
            const selected = selectedKey !== null && selectedKey === key;
            return (
              <tr
                key={key}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                aria-selected={selected || undefined}
                className={`transition-colors duration-[var(--motion-fast)] ${
                  selected
                    ? "bg-surface-selected text-ink"
                    : "hover:bg-surface-hover text-ink"
                } ${onRowClick ? "cursor-pointer" : ""}`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-3 py-2 ${ALIGN_CLS[col.align ?? "left"]} ${col.className ?? ""}`.trim()}
                  >
                    {col.render(row, index)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
