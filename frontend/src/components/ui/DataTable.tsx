"use client";

import { isValidElement, useState, type Key, type ReactNode } from "react";
import { CalendarDays, Search, X } from "lucide-react";

export interface DataTableColumn<T> {
  label: string;
  render: (row: T) => ReactNode;
  align?: "left" | "right";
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

/**
 * A From/To filter appears automatically when a column shows dates, and lists
 * longer than one page also get a search box and pagination, so a new screen
 * needs no extra code. Printing includes every matching row.
 */
export function DataTable<T>({
  rows,
  columns,
  empty,
  rowKey,
  pageSize = PAGE_SIZE,
  dateFilter = true,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  empty: string;
  rowKey?: (row: T, index: number) => Key;
  pageSize?: number;
  /** Turn off on a screen that already has its own date filter. */
  dateFilter?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [dateLabel, setDateLabel] = useState("");
  const [page, setPage] = useState(0);

  if (rows.length === 0) {
    return <p className="py-4 text-center text-sm text-zinc-400">{empty}</p>;
  }

  const hasControls = rows.length > pageSize;
  const terms = hasControls ? query.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const keyed: { row: T; key: Key }[] = rows.map((row, idx) => ({ row, key: rowKey ? rowKey(row, idx) : idx }));

  // Shown however short the list is, unlike search and pagination.
  const dateColumns = dateFilter ? columns.filter((col) => col.label && isDateColumn(col, rows)) : [];
  const dateColumn = dateColumns.find((col) => col.label === dateLabel) ?? dateColumns[0];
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
  const filtered = terms.length > 0 || filteringDates;

  /** Applies a filter change and goes back to the first page. */
  const change = (set: (value: string) => void, value: string) => {
    set(value);
    setPage(0);
  };

  const clearFilters = () => {
    setQuery("");
    setFrom("");
    setTo("");
    setPage(0);
  };

  const fieldShell =
    "rounded-lg border border-zinc-200 bg-zinc-50 transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-100";
  const dateInput = "bg-transparent py-2 text-sm text-zinc-700 focus:outline-none";
  const pagerButton =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40";

  return (
    <div>
      {(hasControls || dateColumn) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
          {hasControls && (
            <div className={`flex min-w-56 flex-1 items-center gap-2 px-3 sm:max-w-sm ${fieldShell}`}>
              <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              <input
                type="search"
                aria-label="Search this list"
                placeholder="Search this list…"
                value={query}
                onChange={(e) => change(setQuery, e.target.value)}
                className="w-full bg-transparent py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => change(setQuery, "")}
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
              {dateColumns.length > 1 ? (
                <select
                  aria-label="Date to filter by"
                  value={dateColumn.label}
                  onChange={(e) => change(setDateLabel, e.target.value)}
                  className={`font-medium ${dateInput}`}
                >
                  {dateColumns.map((col) => (
                    <option key={col.label} value={col.label}>
                      {col.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-sm font-medium text-zinc-600">{dateColumn.label}</span>
              )}
              <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                From
                <input
                  type="date"
                  aria-label="From date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => change(setFrom, e.target.value)}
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
                  onChange={(e) => change(setTo, e.target.value)}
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
            {matches.map(({ row, key }, idx) => (
              <tr
                key={key}
                className={`border-t border-zinc-100 ${idx >= first && idx < last ? "" : "hidden print:table-row"}`}
              >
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
      )}

      {hasControls && matches.length > 0 && (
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
