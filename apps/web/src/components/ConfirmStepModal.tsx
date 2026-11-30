"use client";

import { useEffect, useRef, useState } from "react";
import type { RecruitingPreview } from "@internal-tool/shared";

// Confirmation for a recruiting button (Exec round done, Accept all, Recruiting done):
// lists every email kind with its recipient count, and keeps Confirm disabled until the
// preview has loaded and nothing blocks the step (TDD 2.3 Recruiting Emails).
export function ConfirmStepModal({
  title,
  description,
  confirmLabel,
  loadPreview,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  loadPreview: () => Promise<RecruitingPreview>;
  // Returns a summary of what happened, or throws an Error with a message to show.
  onConfirm: () => Promise<string>;
  onClose: (changed: boolean) => void;
}) {
  const [preview, setPreview] = useState<RecruitingPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ignore = false;
    loadPreview()
      .then((loaded) => !ignore && setPreview(loaded))
      .catch(
        (e: unknown) =>
          !ignore && setError(e instanceof Error ? e.message : "Couldn't load the preview.")
      );
    dialog.current?.focus();
    return () => {
      ignore = true;
    };
  }, [loadPreview]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await onConfirm());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const blocked = !preview || preview.blockers.length > 0 || preview.alreadyDone;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-step-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl focus:outline-none"
      >
        <h2 id="confirm-step-title" className="text-lg font-semibold text-navy">
          {title}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">{description}</p>

        {result ? (
          <p role="status" className="mt-4 rounded-lg bg-teal/15 p-3 text-sm text-neutral-800">
            {result}
          </p>
        ) : (
          <>
            {!preview && !error && (
              <p role="status" className="mt-4 text-sm text-neutral-500">
                Loading preview…
              </p>
            )}
            {preview && (
              <>
                <h3 className="mt-4 text-sm font-semibold text-neutral-800">
                  Emails that will go out
                </h3>
                {preview.emails.length === 0 ? (
                  <p className="mt-1 text-sm text-neutral-600">None.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
                    {preview.emails.map((email) => (
                      <li key={email.kind} className="flex justify-between px-3 py-2 text-sm">
                        <span>{email.label}</span>
                        <span className="font-semibold text-navy">{email.recipientCount}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {preview.blockers.map((blocker) => (
                  <p
                    key={blocker}
                    role="alert"
                    className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                  >
                    {blocker}
                  </p>
                ))}
                {preview.warnings.map((warning) => (
                  <p
                    key={warning}
                    className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    {warning}
                  </p>
                ))}
              </>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onClose(result !== null)}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
          >
            {result ? "Close" : "Cancel"}
          </button>
          {!result && (
            <button
              type="button"
              onClick={confirm}
              disabled={blocked || busy}
              className="rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Working…" : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
