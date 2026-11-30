"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  APPLICATION_TRACKS,
  ROLE_PREFERENCES,
  type ApplicationTab,
  type SubmissionList,
} from "@internal-tool/shared";
import { FilterPanel, type FilterGroup } from "@/components/FilterPanel";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { ROLE_LABELS, STATUS_LABELS, TRACK_LABELS } from "@/lib/labels";

const TABS: { key: ApplicationTab; label: string }[] = [
  { key: "exec", label: "Exec" },
  { key: "project", label: "Project" },
  { key: "education", label: "Education" },
];

const PAGE_SIZE = 50;

type Filters = Record<string, string | undefined>;

function filterGroups(tab: ApplicationTab): FilterGroup[] {
  const statuses =
    tab === "exec"
      ? (["submitted", "interviewed", "selected", "not_selected"] as const)
      : (["submitted", "accepted", "rejected"] as const);
  const groups: FilterGroup[] = [
    {
      key: "status",
      label: "Status",
      options: statuses.map((value) => ({ value, label: STATUS_LABELS[value] })),
    },
    {
      key: "attended",
      label: "Attended interest meeting",
      options: [
        { value: "true", label: "Attended" },
        { value: "false", label: "Didn't attend" },
      ],
    },
  ];
  if (tab !== "exec") {
    groups.unshift({
      key: "track",
      label: "Track",
      options: APPLICATION_TRACKS.map((value) => ({ value, label: TRACK_LABELS[value] })),
    });
  }
  if (tab === "project") {
    groups.splice(1, 0, {
      key: "rolePreference",
      label: "Preferred role",
      options: ROLE_PREFERENCES.map((value) => ({ value, label: ROLE_LABELS[value] })),
    });
  }
  return groups;
}

// Applications (TDD 2.3 Reviewing Applications): Exec / Project / Education tabs with
// search, filters, sorting and CSV export, in the roster-table pattern from Figma.
export default function ApplicationsPage() {
  const [tab, setTab] = useState<ApplicationTab>("exec");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [sort, setSort] = useState<"submitted" | "name" | "score">("submitted");
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [list, setList] = useState<SubmissionList | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Debounce the search box.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const params = useMemo(() => {
    const result: Record<string, string> = {
      tab,
      sort,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    };
    if (query) result.search = query;
    for (const [key, value] of Object.entries(filters)) if (value) result[key] = value;
    return result;
  }, [tab, sort, page, query, filters]);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await api.api.v1.submissions.$get({ query: params });
        if (ignore) return;
        if (!res.ok) {
          setError(await errorMessage(res));
          return;
        }
        setList((await res.json()) as SubmissionList);
        setError(null);
      } catch {
        if (!ignore) setError("Couldn't reach the server. Check your connection and refresh.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, [params]);

  const exportHref = `/api/v1/submissions/export.csv?${new URLSearchParams(
    Object.fromEntries(
      Object.entries(params).filter(([key]) => key !== "page" && key !== "pageSize")
    )
  )}`;
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold text-navy">Applications</h1>
        <label className="relative">
          <span className="sr-only">Search applications</span>
          <input
            type="search"
            placeholder="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-64 rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-navy focus:ring-1 focus:ring-navy focus:outline-none"
          />
        </label>
        <div className="relative">
          <button
            type="button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((open) => !open)}
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Filter{activeFilters > 0 ? ` (${activeFilters})` : ""}
          </button>
          {showFilters && (
            <FilterPanel
              groups={filterGroups(tab)}
              value={filters}
              onClose={() => setShowFilters(false)}
              onApply={(next) => {
                setFilters(next);
                setPage(1);
                setShowFilters(false);
              }}
            />
          )}
        </div>
        <label className="text-sm text-neutral-700">
          <span className="sr-only">Sort by</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
          >
            <option value="submitted">Newest first</option>
            <option value="name">Name</option>
            <option value="score">Average score</option>
          </select>
        </label>
        <a
          href={exportHref}
          className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          CSV export
        </a>
      </div>

      <div
        role="tablist"
        aria-label="Application type"
        className="mt-6 flex gap-1 border-b border-neutral-200"
      >
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setFilters({});
              setPage(1);
            }}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${
              tab === key
                ? "border-navy text-navy"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-100 text-neutral-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Name</th>
              {tab !== "exec" && <th className="px-4 py-3 font-semibold">Track</th>}
              {tab === "project" && <th className="px-4 py-3 font-semibold">Preferred role</th>}
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Attended</th>
              <th className="px-4 py-3 font-semibold">Avg score</th>
              <th className="px-4 py-3 font-semibold">My score</th>
            </tr>
          </thead>
          <tbody>
            {list?.items.map((item) => (
              <tr key={item.id} className="border-t border-neutral-200 hover:bg-neutral-50">
                <td className="px-4 py-3">
                  <Link
                    href={`/recruitment/applications/${item.id}`}
                    className="font-medium text-navy hover:underline"
                  >
                    {item.firstName} {item.lastName}
                  </Link>
                  <div className="text-xs text-neutral-500">{item.email}</div>
                </td>
                {tab !== "exec" && (
                  <td className="px-4 py-3">{item.track ? TRACK_LABELS[item.track] : "—"}</td>
                )}
                {tab === "project" && (
                  <td className="px-4 py-3">
                    {item.rolePreference ? ROLE_LABELS[item.rolePreference] : "—"}
                  </td>
                )}
                <td className="px-4 py-3">
                  <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
                    {STATUS_LABELS[item.status]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {item.attended ? (
                    <span aria-label="Attended" className="font-bold text-teal-600">
                      ✓
                    </span>
                  ) : (
                    <span className="sr-only">No</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {item.averageScore ?? "—"}
                  {item.reviewCount > 0 && (
                    <span className="ml-1 text-xs text-neutral-500">({item.reviewCount})</span>
                  )}
                </td>
                <td className="px-4 py-3">{item.myScore ?? "—"}</td>
              </tr>
            ))}
            {list && list.items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-neutral-500">
                  No applications match.
                </td>
              </tr>
            )}
            {!list && !error && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-neutral-500" role="status">
                  Loading applications…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {list && pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-2 text-sm">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
            className="rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}
