"use client";

import { isValidElement, useEffect, useState, type Key, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, Search, X } from "lucide-react";

// ─── Controlled filter state (use when toolbar lives outside the Card) ────────

export interface DataTableStats {
  matchCount: number;
  rowCount: number;
  pageCount: number;
  first: number;
  last: number;
}

export interface DataTableFilter {
  query: string;
  from: string;
  to: string;
  dateLabel: string;
  page: number;
  setQuery: (v: string) => void;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
  setDateLabel: (v: string) => void;
  setPage: (v: number) => void;
  clearFilters: () => void;
  stats: DataTableStats | null;
  setStats: (s: DataTableStats) => void;
}

export function useDataTableFilter(): DataTableFilter {
  const [query, setQueryRaw] = useState("");
  const [from, setFromRaw] = useState("");
  const [to, setToRaw] = useState("");
  const [dateLabel, setDateLabelRaw] = useState("");
  const [page, setPage] = useState(0);
  const [stats, setStats] = useState<DataTableStats | null>(null);

  const change = (set: (v: string) => void, value: string) => {
    set(value);
    setPage(0);
  };

  return {
    query, from, to, dateLabel, page, stats, setStats,
    setQuery: (v) => change(setQueryRaw, v),
    setFrom: (v) => change(setFromRaw, v),
    setTo: (v) => change(setToRaw, v),
    setDateLabel: (v) => change(setDateLabelRaw, v),
    setPage,
    clearFilters: () => { setQueryRaw(""); setFromRaw(""); setToRaw(""); setPage(0); },
  };
}

export interface DataTableColumn<T> {
  label: string;
  render: (row: T) => ReactNode;
  align?: "left" | "center" | "right";
  minWidth?: number;
  headerClassName?: string;
  cellClassName?: string;
  sortKey?: string;
  sortDirection?: "asc" | "desc" | null;
  onSort?: (key: string) => void;
}

const PAGE_SIZE = 10;

/** The words a cell shows on screen, so search matches what the user can read. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (isValidElement(node)) {
    const { children, status } = node.props as { children?: ReactNode; status?: string };
    // StatusBadge takes its label from a prop rather than from children.
    return `${status?.replace(/_/g, " ") ?? ""} ${textOf(children)}`;
  }
  return "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Reads a date as shown on screen ("05 Dec 2026", with or without a time) or as
 * the API sends it, and returns it as YYYY-MM-DD. Null for anything else.
 */
function parseDay(text: string) {
  const shown = /^(\d{1,2}) ([A-Za-z]{3,9}) (\d{4})(?:(?:,| at) .+)?$/.exec(text);
  if (shown) {
    const month = MONTHS.indexOf(shown[2].slice(0, 3).toLowerCase()) + 1;
    return month ? `${shown[3]}-${String(month).padStart(2, "0")}-${shown[1].padStart(2, "0")}` : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text)) return null;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * The days shown in a cell: [] for an empty cell, two for "start – end", and
 * null when the cell holds something other than dates.
 */
function daysIn(node: ReactNode): string[] | null {
  const parts = textOf(node)
    .split("–")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part && part !== "—");
  const days = parts.map(parseDay);
  return days.every((day): day is string => day !== null) ? days : null;
}

/** A column is a date column when it has a date and nothing that is not one. */
function isDateColumn<T>(column: DataTableColumn<T>, rows: T[]) {
  let found = false;
  for (const row of rows) {
    const days = daysIn(column.render(row));
    if (days === null) return false;
    found ||= days.length > 0;
  }
  return found;
}

/** A cell with two dates (start – end) matches when its span overlaps the range. */
function inRange(node: ReactNode, from: string, to: string) {
  const days = daysIn(node)?.sort();
  if (!days?.length) return false;
  return (!from || days[days.length - 1] >= from) && (!to || days[0] <= to);
}

/** "2026-12-05" as "05 Dec 2026", for the printed note. */
function showDay(day: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(`${day}T00:00:00`),
  );
}

// ─── Standalone toolbar (render outside the Card) ────────────────────────────

export function DataTableToolbar<T>({
  rows,
  columns,
  filter,
  pageSize = PAGE_SIZE,
  dateFilter = true,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  filter: DataTableFilter;
  pageSize?: number;
  dateFilter?: boolean;
}) {
  const { query, from, to, dateLabel, setQuery, setFrom, setTo, setDateLabel, clearFilters } = filter;
  const hasControls = true;
  const dateColumns = dateFilter ? columns.filter((col) => col.label && isDateColumn(col, rows)) : [];
  const dateColumn = dateColumns.find((col) => col.label === dateLabel) ?? dateColumns[0];
  const filteringDates = Boolean(dateColumn && (from || to));

  const fieldShell =
    "rounded-lg border border-zinc-200 bg-zinc-50 transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-100";
  const dateInput = "bg-transparent py-2 text-sm text-zinc-700 focus:outline-none";

  if (rows.length === 0 && !dateColumn) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
      {hasControls && (
        <div className={`flex min-w-56 flex-1 items-center gap-2 px-3 sm:max-w-sm ${fieldShell}`}>
          <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            type="search"
            aria-label="Search this list"
            placeholder="Search this list…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")}
              className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
      {dateColumn && (
        <div role="group" aria-label="Filter by date"
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 ${fieldShell}`}>
          <CalendarDays className="h-4 w-4 shrink-0 text-zinc-400" />
          {dateColumns.length > 1 && (
            <select aria-label="Date to filter by" value={dateColumn.label}
              onChange={(e) => setDateLabel(e.target.value)}
              className={`font-medium ${dateInput}`}>
              {dateColumns.map((col) => (
                <option key={col.label} value={col.label}>{col.label}</option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1.5 text-xs text-zinc-500">
            From
            <input type="date" aria-label="From date" value={from} max={to || undefined}
              onChange={(e) => setFrom(e.target.value)} className={dateInput} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-zinc-500">
            To
            <input type="date" aria-label="To date" value={to} min={from || undefined}
              onChange={(e) => setTo(e.target.value)} className={dateInput} />
          </label>
        </div>
      )}
      {(query || filteringDates) && (
        <button type="button" onClick={clearFilters}
          className="rounded-lg px-2 py-2 text-xs font-medium text-indigo-600 hover:bg-indigo-50">
          Clear filters
        </button>
      )}
    </div>
  );
}

// ─── Standalone pagination (render outside the Card) ─────────────────────────

export function DataTablePagination({
  filter,
  pageSize = PAGE_SIZE,
}: {
  filter: DataTableFilter;
  pageSize?: number;
}) {
  const { page, setPage, stats } = filter;
  if (!stats || stats.matchCount === 0) return null;

  const { matchCount, rowCount, pageCount, first, last } = stats;
  const current = Math.min(page, pageCount - 1);

  if (matchCount <= pageSize) return null;

  const pagerButton =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40";

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
      <p className="text-xs text-zinc-500">
        Showing {first + 1}–{last} of {matchCount}
        {matchCount < rowCount && ` (filtered from ${rowCount})`}
      </p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0} className={pagerButton}>
          Previous
        </button>
        <span className="text-xs text-zinc-500">
          Page {current + 1} of {pageCount}
        </span>
        <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pageCount - 1} className={pagerButton}>
          Next
        </button>
      </div>
    </div>
  );
}

// ─── Main DataTable ───────────────────────────────────────────────────────────

/**
 * A From/To filter appears automatically when a column shows dates, and lists
 * longer than one page also get a search box and pagination, so a new screen
 * needs no extra code. Printing includes every matching row.
 *
 * Pass `filter` (from `useDataTableFilter`) to move the toolbar outside the
 * component — render `<DataTableToolbar>` wherever you want and the table
 * itself will just show rows + pagination.
 */
export function DataTable<T>({
  rows,
  columns,
  empty,
  rowKey,
  pageSize = PAGE_SIZE,
  dateFilter = true,
  searchable = true,
  filter: externalFilter,
  onRowClick,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  empty: string;
  rowKey?: (row: T, index: number) => Key;
  pageSize?: number;
  /** Turn off on a screen that already has its own date filter. */
  dateFilter?: boolean;
  /** Turn off on summary tables that should not offer a search box. */
  searchable?: boolean;
  /** When provided the internal toolbar is hidden; use DataTableToolbar outside instead. */
  filter?: DataTableFilter;
  onRowClick?: (row: T) => void;
}) {
  const [queryInternal, setQueryInternal] = useState("");
  const [fromInternal, setFromInternal] = useState("");
  const [toInternal, setToInternal] = useState("");
  const [dateLabelInternal, setDateLabelInternal] = useState("");
  const [pageInternal, setPageInternal] = useState(0);

  const controlled = externalFilter !== undefined;

  const query = controlled ? externalFilter.query : queryInternal;
  const from = controlled ? externalFilter.from : fromInternal;
  const to = controlled ? externalFilter.to : toInternal;
  const dateLabel = controlled ? externalFilter.dateLabel : dateLabelInternal;
  const page = controlled ? externalFilter.page : pageInternal;

  const setQuery = controlled ? externalFilter.setQuery : (v: string) => { setQueryInternal(v); setPageInternal(0); };
  const setFrom = controlled ? externalFilter.setFrom : (v: string) => { setFromInternal(v); setPageInternal(0); };
  const setTo = controlled ? externalFilter.setTo : (v: string) => { setToInternal(v); setPageInternal(0); };
  const setDateLabel = controlled ? externalFilter.setDateLabel : (v: string) => { setDateLabelInternal(v); setPageInternal(0); };
  const setPage = controlled ? externalFilter.setPage : setPageInternal;
  const clearFilters = controlled ? externalFilter.clearFilters : () => { setQueryInternal(""); setFromInternal(""); setToInternal(""); setPageInternal(0); };

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const keyed: { row: T; key: Key }[] = rows.map((row, idx) => ({ row, key: rowKey ? rowKey(row, idx) : idx }));

  // Shown however short the list is, unlike search and pagination.
  const dateColumns = dateFilter ? columns.filter((col) => col.label && isDateColumn(col, rows)) : [];
  const dateColumn = dateColumns.find((col) => col.label === dateLabel) ?? dateColumns[0];
  const hasControls = searchable || Boolean(dateColumn);
  const filteringDates = Boolean(dateColumn && (from || to));
  const rangeReversed = Boolean(from && to && from > to);

  const matches = keyed.filter(({ row }) => {
    if (filteringDates && !inRange(dateColumn.render(row), from, to)) return false;
    if (terms.length === 0) return true;
    // Unlabelled columns hold buttons, whose text would match every row.
    const text = columns
      .filter((col) => col.label)
      .map((col) => textOf(col.render(row)))
      .join(" ")
      .toLowerCase();
    // Also without separators, so "25000" finds "₹25,000".
    const haystack = `${text} ${text.replace(/,/g, "")}`;
    return terms.every((term) => haystack.includes(term));
  });

  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  // The list can shrink after an action, so never stay past the last page.
  const current = Math.min(page, pageCount - 1);
  const first = current * pageSize;
  const last = Math.min(first + pageSize, matches.length);

  // Publish pagination stats to the external filter so DataTablePagination can render them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (controlled) {
      externalFilter.setStats({ matchCount: matches.length, rowCount: rows.length, pageCount, first, last });
    }
  }, [controlled, matches.length, rows.length, pageCount, first, last]);
  const filtered = terms.length > 0 || filteringDates;

  const fieldShell =
    "rounded-lg border border-zinc-200 bg-zinc-50 transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-100";
  const dateInput = "bg-transparent py-2 text-sm text-zinc-700 focus:outline-none";
  const pagerButton =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40";

  if (rows.length === 0) {
    return <p className="py-4 text-center text-sm text-zinc-400">{empty}</p>;
  }

  return (
    <div>
      {!controlled && hasControls && (
        <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
          {searchable && (
            <div className={`flex min-w-56 flex-1 items-center gap-2 px-3 sm:max-w-sm ${fieldShell}`}>
              <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              <input
                type="search"
                aria-label="Search this list"
                placeholder="Search this list…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full bg-transparent py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {dateColumn && (
            <div
              role="group"
              aria-label="Filter by date"
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 ${fieldShell}`}
            >
              <CalendarDays className="h-4 w-4 shrink-0 text-zinc-400" />
              {dateColumns.length > 1 && (
                <select
                  aria-label="Date to filter by"
                  value={dateColumn.label}
                  onChange={(e) => setDateLabel(e.target.value)}
                  className={`font-medium ${dateInput}`}
                >
                  {dateColumns.map((col) => (
                    <option key={col.label} value={col.label}>
                      {col.label}
                    </option>
                  ))}
                </select>
              )}
              <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                From
                <input
                  type="date"
                  aria-label="From date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFrom(e.target.value)}
                  className={dateInput}
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                To
                <input
                  type="date"
                  aria-label="To date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                  className={dateInput}
                />
              </label>
            </div>
          )}

          {(query || filteringDates) && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-lg px-2 py-2 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* The inputs are hidden in print, so say what the printed list is limited to. */}
      {filteringDates && (
        <p className="mb-2 hidden text-xs text-zinc-500 print:block">
          {dateColumn.label}: {from ? showDay(from) : "start"} to {to ? showDay(to) : "latest"}
        </p>
      )}

      {matches.length === 0 ? (
        <p className="py-4 text-center text-sm text-zinc-400">
          {filteringDates && rangeReversed
            ? "The From date is after the To date."
            : filtered
              ? "No matches for these filters."
              : empty}
        </p>
      ) : (
        <div className="w-full min-w-0 max-w-full overflow-x-auto print:overflow-visible">
          <table className="w-full table-auto text-sm" style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <thead>
              <tr className="text-left text-zinc-500">
                {columns.map((col) => {
                  const sortable = col.sortKey !== undefined && typeof col.onSort === "function";
                  const direction = sortable ? col.sortDirection : undefined;
                  const tooltip = direction === "asc" ? "Sort descending" : "Sort ascending";
                  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
                  return (
                    <th
                      key={col.label}
                      aria-sort={sortable ? (direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none") : undefined}
                      style={col.minWidth ? { minWidth: col.minWidth } : undefined}
                      className={`whitespace-nowrap px-3 py-1 font-medium first:pl-0 last:pr-0 ${col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : ""} ${col.headerClassName ?? ""}`}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => col.onSort!(col.sortKey!)}
                          title={tooltip}
                          aria-label={tooltip}
                          className="inline-flex items-center gap-1 rounded px-0.5 py-0.5 transition hover:bg-zinc-100 hover:text-zinc-700 focus:outline-none focus:ring-2 focus:ring-blue-200"
                        >
                          <span>{col.label}</span>
                          <Icon
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 shrink-0 ${direction ? "text-blue-600" : "text-zinc-400"} print:hidden`}
                          />
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {matches.map(({ row, key }, idx) => (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`border-t border-zinc-100 ${onRowClick ? "cursor-pointer hover:bg-zinc-50" : ""} ${idx >= first && idx < last ? "" : "hidden print:table-row"}`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      style={col.minWidth ? { minWidth: col.minWidth } : undefined}
                      className={`px-3 py-2 text-zinc-700 first:pl-0 last:pr-0 ${col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : ""} ${col.cellClassName ?? ""}`}
                    >
                      {(() => {
                        const value = col.render(row);
                        return typeof value === "number" && !Number.isFinite(value) ? "—" : value;
                      })()}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!controlled && hasControls && matches.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <p className="text-xs text-zinc-500">
            Showing {first + 1}–{last} of {matches.length}
            {matches.length < rows.length && ` (filtered from ${rows.length})`}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0} className={pagerButton}>
              Previous
            </button>
            <span className="text-xs text-zinc-500">
              Page {current + 1} of {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage(current + 1)}
              disabled={current >= pageCount - 1}
              className={pagerButton}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
