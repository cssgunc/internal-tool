"use client";

import { useEffect, useState } from "react";
import type { RecruitingPreview } from "@internal-tool/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// The parts of a preview the modal shows; Accept all builds one on the client.
export type StepPreview = Pick<
  RecruitingPreview,
  "emails" | "blockers" | "warnings" | "notes" | "alreadyDone"
>;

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
  loadPreview: () => Promise<StepPreview>;
  // Returns a summary of what happened, or throws an Error with a message to show.
  onConfirm: () => Promise<string>;
  onClose: (changed: boolean) => void;
}) {
  const [preview, setPreview] = useState<StepPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    loadPreview()
      .then((loaded) => !ignore && setPreview(loaded))
      .catch(
        (e: unknown) =>
          !ignore && setError(e instanceof Error ? e.message : "Couldn't load the preview.")
      );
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
    <Dialog open onOpenChange={(open) => !open && !busy && onClose(result !== null)}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-navy">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {result ? (
          <Alert role="status" className="bg-teal/15">
            <AlertDescription className="text-foreground">{result}</AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-3">
            {!preview && !error && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading preview…
              </p>
            )}
            {preview && (
              <>
                <h3 className="text-sm font-semibold">Emails that will go out</h3>
                {preview.emails.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None.</p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {preview.emails.map((email) => (
                      <li key={email.kind} className="flex justify-between px-3 py-2 text-sm">
                        <span>{email.label}</span>
                        <span className="font-semibold text-navy">{email.recipientCount}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {(preview.notes ?? []).map((note) => (
                  <p key={note} className="mt-3 text-sm text-neutral-700">
                    {note}
                  </p>
                ))}
                {preview.blockers.map((blocker) => (
                  <Alert key={blocker} variant="destructive">
                    <AlertDescription>{blocker}</AlertDescription>
                  </Alert>
                ))}
                {preview.warnings.map((warning) => (
                  <Alert key={warning} role="note" className="border-amber-300 bg-amber-50">
                    <AlertDescription className="text-amber-900">{warning}</AlertDescription>
                  </Alert>
                ))}
              </>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onClose(result !== null)}>
            {result ? "Close" : "Cancel"}
          </Button>
          {!result && (
            <Button type="button" onClick={confirm} disabled={blocked || busy}>
              {busy ? "Working…" : confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
