"use client";

import { useEffect, useState } from "react";
import type { MemberList } from "@internal-tool/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";

// A minimal, read-only members list (exec) so new members can be seen after Recruiting
// done. The full roster page (editing, mass delete, filters) is its own ticket.
export default function MembersPage() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [list, setList] = useState<MemberList | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await api.api.v1.members.$get({
          query: { status: "active", pageSize: "200", ...(query ? { search: query } : {}) },
        });
        if (ignore) return;
        if (res.ok) {
          setList((await res.json()) as MemberList);
          setError(null);
        } else {
          setError(await errorMessage(res));
        }
      } catch {
        if (!ignore) setError("Couldn't reach the server.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, [query]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold text-navy">Members</h1>
        <Input
          type="search"
          aria-label="Search members"
          placeholder="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 w-64"
        />
      </div>
      {list && list.total > list.items.length && (
        <p className="mt-2 text-sm text-muted-foreground">
          Showing {list.items.length} of {list.total}. Search to narrow it down.
        </p>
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
              <TableHead>Email</TableHead>
              <TableHead>Positions this semester</TableHead>
              <TableHead>Account</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list?.items.map((member) => (
              <TableRow key={member.id}>
                <TableCell className="font-medium text-navy">
                  {member.displayName ?? `${member.firstName} ${member.lastName}`}
                </TableCell>
                <TableCell className="text-muted-foreground">{member.email}</TableCell>
                <TableCell className="whitespace-normal">
                  {member.positions && member.positions.length > 0
                    ? member.positions
                        .map(
                          (p) =>
                            p.name +
                            (p.devSubrole ? ` (${p.devSubrole})` : "") +
                            (p.projectName ? ` · ${p.projectName}` : "")
                        )
                        .join(", ")
                    : "—"}
                </TableCell>
                <TableCell>
                  <Badge variant={member.activatedAt ? "default" : "secondary"}>
                    {member.activatedAt ? "Active" : member.invitedAt ? "Invited" : "No account"}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
            {list && list.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  No members match.
                </TableCell>
              </TableRow>
            )}
            {!list && !error && (
              <TableRow>
                <TableCell
                  colSpan={4}
                  role="status"
                  className="py-8 text-center text-muted-foreground"
                >
                  Loading members…
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </main>
  );
}
