"use client";

import { useCallback, useState } from "react";
import type { RecruitingPreview, RecruitingStage, Semester } from "@internal-tool/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { Button } from "@/components/ui/button";
import { AcceptAllButton } from "./AcceptAllButton";
import { ConfirmStepModal } from "./ConfirmStepModal";

type Action = "exec_done";

// Shortcuts to the current stage's recruiting buttons, shown only to the people who can
// use them (TDD 2.3 Recruiting Overview).
export function StageActions({
  semester,
  stage,
  isSuperuser,
  isExec,
  onChanged,
}: {
  semester: Semester;
  stage: RecruitingStage;
  isSuperuser: boolean;
  isExec: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<Action | null>(null);

  const loadExecPreview = useCallback(async (): Promise<RecruitingPreview> => {
    const res = await api.api.v1.semesters[":id"].recruiting.preview.$get({
      param: { id: semester.id },
      query: { step: "exec" },
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as RecruitingPreview;
  }, [semester.id]);

  const confirmExecDone = useCallback(async () => {
    const res = await api.api.v1.semesters[":id"].recruiting["exec-done"].$post({
      param: { id: semester.id },
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    const body = await res.json();
    if (!("invited" in body)) throw new Error("Unexpected response.");
    return (
      `Exec round done. Sent ${body.execRejections} rejection(s) and ${body.invited} invite(s).` +
      (body.failed > 0 ? ` ${body.failed} email(s) failed; check the email provider.` : "")
    );
  }, [semester.id]);

  const showExecDone = isSuperuser && !semester.execRoundDoneAt;
  const showAcceptAll = isExec && !semester.recruitingDoneAt;
  if (!showExecDone && !showAcceptAll) return null;

  return (
    <section aria-labelledby="actions-heading">
      <h2 id="actions-heading" className="text-lg font-semibold text-navy">
        Actions
      </h2>
      <div className="mt-3 flex flex-wrap gap-3">
        {showExecDone && (
          <Button
            type="button"
            size="lg"
            variant={stage === "exec_round" ? "default" : "outline"}
            onClick={() => setOpen("exec_done")}
          >
            Exec round done…
          </Button>
        )}
        {showAcceptAll && <AcceptAllButton semesterId={semester.id} onDone={onChanged} />}
      </div>

      {open === "exec_done" && (
        <ConfirmStepModal
          title="Exec round done"
          description="Locks exec decisions, emails candidates who weren't selected, sends account invites to newly selected execs, and opens the project round. This can't be undone."
          confirmLabel="Exec round done"
          loadPreview={loadExecPreview}
          onConfirm={confirmExecDone}
          onClose={(changed) => {
            setOpen(null);
            if (changed) onChanged();
          }}
        />
      )}
    </section>
  );
}
