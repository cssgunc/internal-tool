"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  DEV_SUBROLES,
  type AssignmentRequest,
  type ProjectPool,
  type ProjectPoolItem,
} from "@internal-tool/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { ROLE_LABELS, TRACK_LABELS } from "@/lib/labels";

type State =
  | { status: "loading" }
  | { status: "closed"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; semesterId: string; pool: ProjectPool };

const ASSIGNMENT_LABELS = { assigned: "Assigned", confirmed: "Confirmed", dropped: "Dropped" };

// Project round (TDD 2.3 Project Round): the pool with one pick column per project,
// contested applicants highlighted, and assign → confirm (position + subrole) or drop.
// The tool only shows picks and overlaps; conflicts are settled in the draft meeting.
export default function ProjectRoundPage() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [editing, setEditing] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const semestersRes = await api.api.v1.semesters.$get({ query: { pageSize: "200" } });
      if (!semestersRes.ok)
        return setState({ status: "error", message: await errorMessage(semestersRes) });
      const semester = (await semestersRes.json()).items.find((s) => s.isCurrent);
      if (!semester) return setState({ status: "error", message: "No semester is current." });

      const res = await api.api.v1.semesters[":id"]["project-pool"].$get({
        param: { id: semester.id },
      });
      if (res.status === 409) {
        return setState({ status: "closed", message: await errorMessage(res) });
      }
      if (!res.ok) return setState({ status: "error", message: await errorMessage(res) });
      setState({
        status: "ready",
        semesterId: semester.id,
        pool: (await res.json()) as ProjectPool,
      });
    } catch {
      setState({ status: "error", message: "Couldn't reach the server." });
    }
  }, []);

  useEffect(() => {
    // Loading data on mount; load() sets state after awaiting the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state.status === "loading") {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <p role="status" className="text-sm text-neutral-600">
          Loading the project pool…
        </p>
      </main>
    );
  }
  if (state.status !== "ready") {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-bold text-navy">Project round</h1>
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={`mt-4 rounded-lg border p-4 text-sm ${
            state.status === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-neutral-200 bg-neutral-50 text-neutral-700"
          }`}
        >
          {state.message}
        </p>
      </main>
    );
  }

  const { pool } = state;
  const projectName = (id: string) =>
    pool.projects.find((p) => p.id === id)?.name ?? "Unknown project";

  const togglePick = async (item: ProjectPoolItem, projectId: string, picked: boolean) => {
    setRowError(null);
    const res = picked
      ? await api.api.v1.submissions[":id"].picks[":projectId"].$delete({
          param: { id: item.id, projectId },
        })
      : await api.api.v1.submissions[":id"].picks.$post({
          param: { id: item.id },
          json: { projectId },
        });
    if (!res.ok) setRowError({ id: item.id, message: await errorMessage(res) });
    await load();
  };

  const saveAssignment = async (item: ProjectPoolItem, body: AssignmentRequest) => {
    setRowError(null);
    const res = await api.api.v1.submissions[":id"].assignment.$put({
      param: { id: item.id },
      json: body,
    });
    if (!res.ok) {
      setRowError({ id: item.id, message: await errorMessage(res) });
      return;
    }
    setEditing(null);
    await load();
  };

  const contested = pool.items.filter((item) => item.isContested).length;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-bold text-navy">Project round</h1>
      <p className="mt-1 text-sm text-neutral-600">
        PMs and Lead Engineers pick the applicants they want. Every project&apos;s picks are
        visible; applicants picked by more than one project are highlighted for the draft meeting.
        {contested > 0 && <strong className="ml-1 text-amber-800">{contested} contested.</strong>}
      </p>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-100 text-neutral-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Applicant</th>
              <th className="px-4 py-3 font-semibold">Avg score</th>
              {pool.projects.map((project) => (
                <th key={project.id} className="px-4 py-3 text-center font-semibold">
                  {project.name}
                </th>
              ))}
              <th className="px-4 py-3 font-semibold">Assignment</th>
              <th className="px-4 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pool.items.map((item) => (
              <Fragment key={item.id}>
                <tr
                  data-contested={item.isContested || undefined}
                  className={`border-t border-neutral-200 ${item.isContested ? "bg-amber-50" : ""}`}
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-navy">
                      {item.firstName} {item.lastName}
                      {item.isContested && (
                        <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          Contested
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-neutral-500">
                      {item.formKey === "returning"
                        ? "Returning"
                        : item.track && TRACK_LABELS[item.track]}
                      {item.rolePreference && ` · ${ROLE_LABELS[item.rolePreference]}`}
                      {item.attended && " · ✓ attended"}
                    </div>
                  </td>
                  <td className="px-4 py-3">{item.averageScore ?? "—"}</td>
                  {pool.projects.map((project) => {
                    const pick = item.picks.find((p) => p.projectId === project.id);
                    const canPick = pool.myProjectIds.includes(project.id);
                    return (
                      <td key={project.id} className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(pick)}
                          disabled={!canPick}
                          title={
                            pick
                              ? `Picked by ${pick.pickedByName}`
                              : canPick
                                ? "Pick"
                                : "Only this project's PM or Lead Engineer can pick"
                          }
                          aria-label={`${project.name} pick for ${item.firstName} ${item.lastName}`}
                          onChange={() => void togglePick(item, project.id, Boolean(pick))}
                          className="h-4 w-4 accent-navy disabled:opacity-60"
                        />
                      </td>
                    );
                  })}
                  <td className="px-4 py-3">
                    {item.assignment ? (
                      <span>
                        {ASSIGNMENT_LABELS[item.assignment.status]}
                        {item.assignment.status !== "dropped" &&
                          ` · ${projectName(item.assignment.projectId)}`}
                      </span>
                    ) : (
                      <span className="text-neutral-500">Unassigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setEditing(editing === item.id ? null : item.id)}
                      className="rounded-lg border border-neutral-300 px-3 py-1 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
                    >
                      {editing === item.id ? "Close" : "Assign…"}
                    </button>
                  </td>
                </tr>
                {editing === item.id && (
                  <tr className="border-t border-neutral-100 bg-neutral-50">
                    <td colSpan={pool.projects.length + 4} className="px-4 py-4">
                      <AssignmentEditor
                        item={item}
                        pool={pool}
                        onSave={(body) => saveAssignment(item, body)}
                      />
                    </td>
                  </tr>
                )}
                {rowError?.id === item.id && (
                  <tr>
                    <td colSpan={pool.projects.length + 4} className="px-4 pb-3">
                      <p role="alert" className="text-sm text-red-600">
                        {rowError.message}
                      </p>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {pool.items.length === 0 && (
              <tr>
                <td
                  colSpan={pool.projects.length + 4}
                  className="px-4 py-8 text-center text-neutral-500"
                >
                  No one is in the project pool.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function AssignmentEditor({
  item,
  pool,
  onSave,
}: {
  item: ProjectPoolItem;
  pool: ProjectPool;
  onSave: (body: AssignmentRequest) => Promise<void>;
}) {
  const current = item.assignment;
  const firstPick = item.picks[0]?.projectId;
  const [projectId, setProjectId] = useState(
    current?.projectId ?? firstPick ?? pool.projects[0]?.id ?? ""
  );
  const [status, setStatus] = useState<AssignmentRequest["status"]>(
    current?.status === "dropped" ? "assigned" : (current?.status ?? "assigned")
  );
  const [positionId, setPositionId] = useState(current?.positionId ?? pool.positions[0]?.id ?? "");
  const [devSubrole, setDevSubrole] = useState<string>(current?.devSubrole ?? "");
  const [notes, setNotes] = useState(current?.interviewNotes ?? "");
  const [saving, setSaving] = useState(false);
  const isDeveloper = pool.positions.find((p) => p.id === positionId)?.name === "Developer";

  const submit = async (nextStatus = status) => {
    setSaving(true);
    await onSave({
      // Dropping applies to the project they're assigned to.
      projectId: nextStatus === "dropped" && current ? current.projectId : projectId,
      status: nextStatus,
      interviewNotes: notes.trim() || null,
      ...(nextStatus === "confirmed"
        ? {
            positionId,
            ...(isDeveloper && devSubrole
              ? { devSubrole: devSubrole as AssignmentRequest["devSubrole"] }
              : {}),
          }
        : {}),
    });
    setSaving(false);
  };

  return (
    <form
      className="grid gap-3 md:grid-cols-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="text-sm font-medium text-neutral-800">
        Project
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
        >
          {pool.projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium text-neutral-800">
        Status
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as AssignmentRequest["status"])}
          className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
        >
          <option value="assigned">Assigned</option>
          <option value="confirmed">Confirmed</option>
        </select>
      </label>
      {status === "confirmed" && (
        <label className="text-sm font-medium text-neutral-800">
          Position
          <select
            value={positionId}
            onChange={(e) => setPositionId(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
          >
            {pool.positions.map((position) => (
              <option key={position.id} value={position.id}>
                {position.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {status === "confirmed" && isDeveloper && (
        <label className="text-sm font-medium text-neutral-800">
          Subrole
          <select
            value={devSubrole}
            onChange={(e) => setDevSubrole(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
          >
            <option value="">None</option>
            {DEV_SUBROLES.map((subrole) => (
              <option key={subrole} value={subrole}>
                {subrole.charAt(0).toUpperCase() + subrole.slice(1)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-sm font-medium text-neutral-800 md:col-span-5">
        Interview notes (optional)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
        />
      </label>
      <div className="flex gap-2 md:col-span-5">
        <button
          type="submit"
          disabled={saving || !projectId}
          className="rounded-lg bg-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-navy/90 disabled:opacity-60"
        >
          Save
        </button>
        {current && current.status !== "dropped" && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit("dropped")}
            className="rounded-lg border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50"
          >
            Drop
          </button>
        )}
      </div>
    </form>
  );
}
