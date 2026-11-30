"use client";

import { useEffect, useState } from "react";
import type { MemberList } from "@internal-tool/shared";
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
        <label>
          <span className="sr-only">Search members</span>
          <input
            type="search"
            placeholder="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-64 rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-navy focus:ring-1 focus:ring-navy focus:outline-none"
          />
        </label>
      </div>
      {list && list.total > list.items.length && (
        <p className="mt-2 text-sm text-neutral-500">
          Showing {list.items.length} of {list.total}. Search to narrow it down.
        </p>
      )}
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
              <th className="px-4 py-3 font-semibold">Email</th>
              <th className="px-4 py-3 font-semibold">Positions this semester</th>
              <th className="px-4 py-3 font-semibold">Account</th>
            </tr>
          </thead>
          <tbody>
            {list?.items.map((member) => (
              <tr key={member.id} className="border-t border-neutral-200">
                <td className="px-4 py-3 font-medium text-navy">
                  {member.displayName ?? `${member.firstName} ${member.lastName}`}
                </td>
                <td className="px-4 py-3 text-neutral-600">{member.email}</td>
                <td className="px-4 py-3">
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
                </td>
                <td className="px-4 py-3 text-neutral-600">
                  {member.activatedAt ? "Active" : member.invitedAt ? "Invited" : "No account"}
                </td>
              </tr>
            ))}
            {list && list.items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-neutral-500">
                  No members match.
                </td>
              </tr>
            )}
            {!list && !error && (
              <tr>
                <td colSpan={4} role="status" className="px-4 py-8 text-center text-neutral-500">
                  Loading members…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
