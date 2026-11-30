"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  APPLICATION_TRACKS,
  ROLE_PREFERENCES,
  type ApplicationTab,
  type SubmissionList,
} from "@internal-tool/shared";
import { CheckIcon, DownloadIcon, SlidersHorizontalIcon } from "lucide-react";
import { AcceptAllButton } from "@/components/AcceptAllButton";
import { FilterPanel, type FilterGroup } from "@/components/FilterPanel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  const [reloadKey, setReloadKey] = useState(0);
  // The current semester, for Accept all on the Education tab.
  const [semester, setSemester] = useState<{ id: string; recruitingDoneAt: string | null } | null>(
    null
  );

  useEffect(() => {
    let ignore = false;
    api.api.v1.semesters
      .$get({ query: { pageSize: "200" } })
      .then(async (res) => {
        if (!res.ok || ignore) return;
        const current = (await res.json()).items.find((s) => s.isCurrent);
        if (current && !ignore) setSemester(current);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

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
  }, [params, reloadKey]);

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
        <Input
          type="search"
          aria-label="Search applications"
          placeholder="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 w-64"
        />
        <div className="relative">
          <Button
            type="button"
            variant="outline"
            size="lg"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((open) => !open)}
          >
            <SlidersHorizontalIcon aria-hidden="true" />
            Filter{activeFilters > 0 ? ` (${activeFilters})` : ""}
          </Button>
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
        <NativeSelect
          aria-label="Sort by"
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className="[&>select]:h-9"
        >
          <NativeSelectOption value="submitted">Newest first</NativeSelectOption>
          <NativeSelectOption value="name">Name</NativeSelectOption>
          <NativeSelectOption value="score">Average score</NativeSelectOption>
        </NativeSelect>
        <Button asChild variant="outline" size="lg">
          <a href={exportHref}>
            <DownloadIcon aria-hidden="true" />
            CSV export
          </a>
        </Button>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value as ApplicationTab);
          setFilters({});
          setPage(1);
        }}
        className="mt-6"
      >
        <TabsList variant="line" aria-label="Application type">
          {TABS.map(({ key, label }) => (
            <TabsTrigger key={key} value={key} className="px-4">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === "education" && semester && !semester.recruitingDoneAt && (
        <Card className="mt-4 flex-row items-center justify-between gap-3 px-4 py-4">
          <p className="text-sm text-muted-foreground">
            Everyone on the Education track is accepted. &ldquo;Both&rdquo; applicants stay in the
            project pool.
          </p>
          <AcceptAllButton
            semesterId={semester.id}
            primary
            onDone={() => setReloadKey((key) => key + 1)}
          />
        </Card>
      )}

      {error && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="mt-4 rounded-xl border">
        <Table>
          <TableHeader className="bg-muted/60">
            <TableRow>
              <TableHead>Name</TableHead>
              {tab !== "exec" && <TableHead>Track</TableHead>}
              {tab === "project" && <TableHead>Preferred role</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead>Attended</TableHead>
              <TableHead>Avg score</TableHead>
              <TableHead>My score</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list?.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <Link
                    href={`/recruitment/applications/${item.id}`}
                    className="font-medium text-navy hover:underline"
                  >
                    {item.firstName} {item.lastName}
                  </Link>
                  <div className="text-xs text-muted-foreground">{item.email}</div>
                </TableCell>
                {tab !== "exec" && (
                  <TableCell>{item.track ? TRACK_LABELS[item.track] : "—"}</TableCell>
                )}
                {tab === "project" && (
                  <TableCell>
                    {item.rolePreference ? ROLE_LABELS[item.rolePreference] : "—"}
                  </TableCell>
                )}
                <TableCell>
                  <Badge variant="secondary">{STATUS_LABELS[item.status]}</Badge>
                </TableCell>
                <TableCell>
                  {item.attended ? (
                    <CheckIcon aria-label="Attended" className="size-4 text-teal-600" />
                  ) : (
                    <span className="sr-only">No</span>
                  )}
                </TableCell>
                <TableCell>
                  {item.averageScore ?? "—"}
                  {item.reviewCount > 0 && (
                    <span className="ml-1 text-xs text-muted-foreground">({item.reviewCount})</span>
                  )}
                </TableCell>
                <TableCell>{item.myScore ?? "—"}</TableCell>
              </TableRow>
            ))}
            {list && list.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  No applications match.
                </TableCell>
              </TableRow>
            )}
            {!list && !error && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  role="status"
                  className="py-8 text-center text-muted-foreground"
                >
                  Loading applications…
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {list && pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-2 text-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {page} of {pages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </main>
  );
}
