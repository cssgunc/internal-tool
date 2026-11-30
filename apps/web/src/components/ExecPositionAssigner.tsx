"use client";

import { useEffect, useState } from "react";
import type { Position, Project } from "@internal-tool/shared";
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
    <div className="mt-4 border-t border-neutral-100 pt-4">
      <h3 className="text-sm font-semibold text-neutral-800">Assign exec position</h3>
      <label className="mt-2 block text-sm text-neutral-700">
        Position
        <select
          value={positionId}
          onChange={(e) => setPositionId(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
        >
          {positions.map((position) => (
            <option key={position.id} value={position.id}>
              {position.name}
            </option>
          ))}
        </select>
      </label>
      {needsProject && (
        <label className="mt-2 block text-sm text-neutral-700">
          Project
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        onClick={assign}
        disabled={busy || !positionId || (needsProject && !projectId)}
        className="mt-3 w-full rounded-lg border border-navy py-1.5 text-sm font-semibold text-navy hover:bg-navy/5 disabled:opacity-50"
      >
        Assign
      </button>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`mt-2 text-sm ${message.ok ? "text-teal-700" : "text-red-600"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
