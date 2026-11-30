"use client";

import { useEffect, useState } from "react";
import type { Position, Project } from "@internal-tool/shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";

// Superusers assign a selected exec candidate their exec position, including each
// project's PM and Lead Engineer (TDD 2.3 Exec Round). Uses POST /members/:id/positions.
export function ExecPositionAssigner({
  memberId,
  semesterId,
}: {
  memberId: string;
  semesterId: string;
}) {
  const [positions, setPositions] = useState<Position[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [positionId, setPositionId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    (async () => {
      const [positionsRes, projectsRes] = await Promise.all([
        api.api.v1.positions.$get({ query: {} }),
        api.api.v1.projects.$get({ query: { semesterId } }),
      ]);
      if (ignore) return;
      if (positionsRes.ok) {
        const exec = (await positionsRes.json()).items.filter((p) => p.grantsExec);
        setPositions(exec);
        setPositionId(exec[0]?.id ?? "");
      }
      if (projectsRes.ok) {
        const list = (await projectsRes.json()) as Project[];
        setProjects(list);
        setProjectId(list[0]?.id ?? "");
      }
    })().catch(() => !ignore && setMessage({ ok: false, text: "Couldn't load positions." }));
    return () => {
      ignore = true;
    };
  }, [semesterId]);

  const selected = positions.find((p) => p.id === positionId);
  const needsProject = selected?.category === "project";

  const assign = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.api.v1.members[":id"].positions.$post({
        param: { id: memberId },
        json: { positionId, semesterId, ...(needsProject ? { projectId } : {}) },
      });
      setMessage(
        res.ok
          ? { ok: true, text: `Assigned ${selected?.name ?? "the position"}.` }
          : { ok: false, text: await errorMessage(res) }
      );
    } catch {
      setMessage({ ok: false, text: "Couldn't reach the server." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">Assign exec position</h3>
      <div className="space-y-1.5">
        <Label htmlFor={`${memberId}-position`}>Position</Label>
        <NativeSelect
          id={`${memberId}-position`}
          className="w-full"
          value={positionId}
          onChange={(e) => setPositionId(e.target.value)}
        >
          {positions.map((position) => (
            <NativeSelectOption key={position.id} value={position.id}>
              {position.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {needsProject && (
        <div className="space-y-1.5">
          <Label htmlFor={`${memberId}-project`}>Project</Label>
          <NativeSelect
            id={`${memberId}-project`}
            className="w-full"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.map((project) => (
              <NativeSelectOption key={project.id} value={project.id}>
                {project.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={assign}
        disabled={busy || !positionId || (needsProject && !projectId)}
      >
        Assign
      </Button>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-sm ${message.ok ? "text-teal-700" : "text-destructive"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
