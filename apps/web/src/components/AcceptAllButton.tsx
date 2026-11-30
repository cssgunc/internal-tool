"use client";

import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { ConfirmStepModal, type StepPreview } from "./ConfirmStepModal";

// Accept all (TDD 2.3 Education Round): any exec, at any point before Recruiting done.
export function AcceptAllButton({
  semesterId,
  onDone,
  primary = false,
}: {
  semesterId: string;
  onDone: () => void;
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const loadPreview = useCallback(async (): Promise<StepPreview> => {
    const res = await api.api.v1.submissions.$get({
      query: { tab: "education", track: "education", status: "submitted", pageSize: "1" },
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    const count = (await res.json()).total;
    return {
      emails: [],
      blockers: count === 0 ? ["There are no Education-only applicants left to accept."] : [],
      warnings: [],
      notes: [
        `${count} Education-only applicant(s) will be added to the roster as Education Students, with no account.`,
        '"Both" applicants stay in the project pool; if no project confirms them, Recruiting done makes them Education Students.',
        "No email goes out now. The education congrats email is sent at Recruiting done.",
      ],
      alreadyDone: false,
    };
  }, []);

  const confirm = useCallback(async () => {
    const res = await api.api.v1.semesters[":id"].education["accept-all"].$post({
      param: { id: semesterId },
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    const body = await res.json();
    if (!("accepted" in body)) throw new Error("Unexpected response.");
    return `Accepted ${body.accepted} Education applicant(s).`;
  }, [semesterId]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`rounded-lg px-4 py-2 text-sm font-semibold ${
          primary
            ? "bg-navy text-white hover:bg-navy/90"
            : "border border-neutral-300 text-neutral-800 hover:bg-neutral-50"
        }`}
      >
        Accept all…
      </button>
      {open && (
        <ConfirmStepModal
          title="Accept all Education applicants"
          description="Everyone on the Education track is accepted for now (TDD 2.3)."
          confirmLabel="Accept all"
          loadPreview={loadPreview}
          onConfirm={confirm}
          onClose={(changed) => {
            setOpen(false);
            if (changed) onDone();
          }}
        />
      )}
    </>
  );
}
