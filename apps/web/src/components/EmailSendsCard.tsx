"use client";

import { useCallback, useEffect, useState } from "react";
import type { EmailKind, EmailSendList } from "@internal-tool/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";

const KIND_LABELS: Partial<Record<EmailKind, string>> = {
  invite: "Invites",
  exec_rejection: "Exec rejections",
  returner_congrats: "Returner congrats",
  education_congrats: "Education congrats",
  rejection: "Rejections",
};

// The recruiting emails sent this semester (superuser). Emails the provider rejected can
// be resent here; placements aren't redone (TDD 3.2).
export function EmailSendsCard({
  semesterId,
  refreshKey,
}: {
  semesterId: string;
  refreshKey?: unknown;
}) {
  const [list, setList] = useState<EmailSendList | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await api.api.v1.semesters[":id"].recruiting.sends.$get({
      param: { id: semesterId },
    });
    if (res.ok) setList((await res.json()) as EmailSendList);
  }, [semesterId]);

  useEffect(() => {
    // Loading data; load() sets state after awaiting the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().catch(() => {});
  }, [load, refreshKey]);

  const resend = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.api.v1.semesters[":id"].recruiting.resend.$post({
        param: { id: semesterId },
      });
      if (!res.ok) {
        setMessage(await errorMessage(res));
        return;
      }
      const body = await res.json();
      if ("retried" in body) {
        setMessage(
          body.stillFailed === 0
            ? `Resent ${body.retried} email(s).`
            : `Resent ${body.retried - body.stillFailed} of ${body.retried}; ${body.stillFailed} still failed. Check the email provider and try again.`
        );
      }
      await load();
    } catch {
      setMessage("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  if (!list || list.items.length === 0) return null;
  const failed = list.items.reduce((sum, item) => sum + item.failedCount, 0);

  return (
    <Card aria-labelledby="sends-heading">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-navy">
          <h2 id="sends-heading">Recruiting emails</h2>
        </CardTitle>
        {failed > 0 && (
          <Button type="button" variant="destructive" disabled={busy} onClick={resend}>
            {busy ? "Resending…" : `Resend ${failed} failed`}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-lg border">
          {list.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>{KIND_LABELS[item.kind] ?? item.kind}</span>
              <span className="flex items-center gap-2">
                {item.recipientCount} sent
                {item.failedCount > 0 && (
                  <Badge variant="destructive">{item.failedCount} failed</Badge>
                )}
              </span>
            </li>
          ))}
        </ul>
        {message && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
