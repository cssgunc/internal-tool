"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  DEV_SUBROLES,
  type AssignmentRequest,
  type ProjectPool,
  type ProjectPoolItem,
} from "@internal-tool/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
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
        {state.status === "error" ? (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        ) : (
          <Alert role="status" className="mt-4">
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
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
      <p className="mt-1 text-sm text-muted-foreground">
        PMs and Lead Engineers pick the applicants they want. Every project&apos;s picks are
        visible; applicants picked by more than one project are highlighted for the draft meeting.
        {contested > 0 && <strong className="ml-1 text-amber-800">{contested} contested.</strong>}
      </p>

      <div className="mt-6 rounded-xl border">
        <Table>
          <TableHeader className="bg-muted/60">
            <TableRow>
              <TableHead>Applicant</TableHead>
              <TableHead>Avg score</TableHead>
              {pool.projects.map((project) => (
                <TableHead key={project.id} className="text-center">
                  {project.name}
                </TableHead>
              ))}
              <TableHead>Assignment</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pool.items.map((item) => (
              <Fragment key={item.id}>
                <TableRow
                  data-contested={item.isContested || undefined}
                  className={item.isContested ? "bg-amber-50 hover:bg-amber-100/70" : undefined}
                >
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium text-navy">
                      {item.firstName} {item.lastName}
                      {item.isContested && (
                        <Badge className="bg-amber-200 text-amber-900">Contested</Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.formKey === "returning"
                        ? "Returning"
                        : item.track && TRACK_LABELS[item.track]}
                      {item.rolePreference && ` · ${ROLE_LABELS[item.rolePreference]}`}
                      {item.attended && " · ✓ attended"}
                    </div>
                  </TableCell>
                  <TableCell>{item.averageScore ?? "—"}</TableCell>
                  {pool.projects.map((project) => {
                    const pick = item.picks.find((p) => p.projectId === project.id);
                    const canPick = pool.myProjectIds.includes(project.id);
                    return (
                      <TableCell key={project.id} className="text-center">
                        <Checkbox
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
                          onCheckedChange={() => void togglePick(item, project.id, Boolean(pick))}
                        />
                      </TableCell>
                    );
                  })}
                  <TableCell>
                    {item.assignment ? (
                      <span>
                        {ASSIGNMENT_LABELS[item.assignment.status]}
                        {item.assignment.status !== "dropped" &&
                          ` · ${projectName(item.assignment.projectId)}`}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Unassigned</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditing(editing === item.id ? null : item.id)}
                    >
                      {editing === item.id ? "Close" : "Assign…"}
                    </Button>
                  </TableCell>
                </TableRow>
                {editing === item.id && (
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableCell
                      colSpan={pool.projects.length + 4}
                      className="py-4 whitespace-normal"
                    >
                      <AssignmentEditor
                        item={item}
                        pool={pool}
                        onSave={(body) => saveAssignment(item, body)}
                      />
                    </TableCell>
                  </TableRow>
                )}
                {rowError?.id === item.id && (
                  <TableRow>
                    <TableCell colSpan={pool.projects.length + 4}>
                      <p role="alert" className="text-sm text-destructive">
                        {rowError.message}
                      </p>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
            {pool.items.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={pool.projects.length + 4}
                  className="py-8 text-center text-muted-foreground"
                >
                  No one is in the project pool.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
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
      <div className="space-y-1.5">
        <Label htmlFor={`${item.id}-project`}>Project</Label>
        <NativeSelect
          id={`${item.id}-project`}
          className="w-full"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          {pool.projects.map((project) => (
            <NativeSelectOption key={project.id} value={project.id}>
              {project.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${item.id}-status`}>Status</Label>
        <NativeSelect
          id={`${item.id}-status`}
          className="w-full"
          value={status}
          onChange={(e) => setStatus(e.target.value as AssignmentRequest["status"])}
        >
          <NativeSelectOption value="assigned">Assigned</NativeSelectOption>
          <NativeSelectOption value="confirmed">Confirmed</NativeSelectOption>
        </NativeSelect>
      </div>
      {status === "confirmed" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${item.id}-position`}>Position</Label>
          <NativeSelect
            id={`${item.id}-position`}
            className="w-full"
            value={positionId}
            onChange={(e) => setPositionId(e.target.value)}
          >
            {pool.positions.map((position) => (
              <NativeSelectOption key={position.id} value={position.id}>
                {position.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
      {status === "confirmed" && isDeveloper && (
        <div className="space-y-1.5">
          <Label htmlFor={`${item.id}-subrole`}>Subrole</Label>
          <NativeSelect
            id={`${item.id}-subrole`}
            className="w-full"
            value={devSubrole}
            onChange={(e) => setDevSubrole(e.target.value)}
          >
            <NativeSelectOption value="">None</NativeSelectOption>
            {DEV_SUBROLES.map((subrole) => (
              <NativeSelectOption key={subrole} value={subrole}>
                {subrole.charAt(0).toUpperCase() + subrole.slice(1)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="space-y-1.5 md:col-span-5">
        <Label htmlFor={`${item.id}-notes`}>Interview notes (optional)</Label>
        <Textarea
          id={`${item.id}-notes`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
        />
      </div>
      <div className="flex gap-2 md:col-span-5">
        <Button type="submit" disabled={saving || !projectId}>
          Save
        </Button>
        {current && current.status !== "dropped" && (
          <Button
            type="button"
            variant="destructive"
            disabled={saving}
            onClick={() => void submit("dropped")}
          >
            Drop
          </Button>
        )}
      </div>
    </form>
  );
}
