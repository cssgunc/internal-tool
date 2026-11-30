"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { CheckIcon, PencilIcon } from "lucide-react";
import { isSectionVisible, type FormField, type SubmissionDetail } from "@internal-tool/shared";
import { ExecPositionAssigner } from "@/components/ExecPositionAssigner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { ROLE_LABELS, STATUS_LABELS, TRACK_LABELS } from "@/lib/labels";
import { useMe } from "@/lib/use-me";

const EXEC_STATUSES = ["interviewed", "selected", "not_selected"] as const;

function formatAnswer(field: FormField, value: unknown): string {
  const label = (option: string) => field.optionLabels?.[option] ?? option;
  if (Array.isArray(value)) return value.map((item) => label(String(item))).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && field.options) return label(value);
  return String(value);
}

// One application (TDD 2.3 Reviewing Applications): answers by form section, the
// attended checkmark and out-of-date banner, every exec's score, and the viewer's own
// 1–5 score and note. Exec applications also get the interview status control.
export default function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await api.api.v1.submissions[":id"].$get({ param: { id } });
        if (ignore) return;
        if (res.ok) setDetail((await res.json()) as SubmissionDetail);
        else setError(await errorMessage(res));
      } catch {
        if (!ignore) setError("Couldn't reach the server.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, [id]);

  if (error) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <BackLink />
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </main>
    );
  }
  if (!detail) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <p role="status" className="text-sm text-muted-foreground">
          Loading application…
        </p>
      </main>
    );
  }

  const myId = me.status === "ready" ? me.me.member?.id : undefined;
  const sections = detail.definition.sections.filter(
    (section) =>
      isSectionVisible(section, detail.answers) &&
      section.fields.some((field) => detail.answers[field.id] !== undefined)
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <BackLink />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-navy">
          {detail.firstName} {detail.lastName}
        </h1>
        <Badge variant="secondary">{STATUS_LABELS[detail.status]}</Badge>
        {detail.attended && (
          <Badge className="bg-teal/20 text-teal-900">
            <CheckIcon aria-hidden="true" />
            Attended interest meeting
          </Badge>
        )}
        <Button asChild variant="outline" className="ml-auto">
          <Link href={`/recruitment/applications/${detail.id}/edit`}>
            <PencilIcon aria-hidden="true" />
            Edit answers
          </Link>
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {detail.formTitle} · {detail.email}
        {detail.track && ` · ${TRACK_LABELS[detail.track]}`}
        {detail.rolePreference && ` · prefers ${ROLE_LABELS[detail.rolePreference]}`}
      </p>

      {detail.isOutdated && (
        <Alert role="note" className="mt-4 border-amber-300 bg-amber-50 text-amber-900">
          <AlertDescription className="text-amber-900">
            This application is from an earlier semester, so its information may be out of date.
          </AlertDescription>
        </Alert>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {sections.map((section) => (
            <Card key={section.id}>
              <CardHeader>
                <CardTitle className="text-navy">
                  <h2>{section.title}</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3">
                  {section.fields
                    .filter((field) => detail.answers[field.id] !== undefined)
                    .map((field) => (
                      <div key={field.id}>
                        <dt className="text-sm font-medium text-muted-foreground">{field.label}</dt>
                        <dd className="mt-0.5 text-sm whitespace-pre-wrap">
                          {formatAnswer(field, detail.answers[field.id])}
                        </dd>
                      </div>
                    ))}
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>

        <aside className="space-y-4">
          {detail.formKey === "exec" && (
            <StatusControl
              detail={detail}
              onChange={setDetail}
              isSuperuser={me.status === "ready" && me.me.accessRole === "superuser"}
            />
          )}
          {/* Remounts once /me loads, so the form starts from my saved note. */}
          <MyReview key={myId ?? "me"} detail={detail} myId={myId} onChange={setDetail} />
          <Card>
            <CardHeader>
              <CardTitle className="text-navy">
                <h2>
                  All reviews
                  {detail.averageScore !== null && (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      avg {detail.averageScore}
                    </span>
                  )}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detail.reviews.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reviews yet.</p>
              ) : (
                <ul className="space-y-3">
                  {detail.reviews.map((review) => (
                    <li key={review.reviewerId} className="text-sm">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{review.reviewerName}</span>
                        <span className="font-semibold text-navy">{review.score ?? "—"}/5</span>
                      </div>
                      {review.note && (
                        <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                          {review.note}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </main>
  );
}

function BackLink() {
  return (
    <Button asChild variant="link" className="px-0">
      <Link href="/recruitment/applications">← Applications</Link>
    </Button>
  );
}

function MyReview({
  detail,
  myId,
  onChange,
}: {
  detail: SubmissionDetail;
  myId: string | undefined;
  onChange: (detail: SubmissionDetail) => void;
}) {
  const mine = detail.reviews.find((review) => review.reviewerId === myId);
  const [score, setScore] = useState<number | null>(mine?.score ?? detail.myScore);
  const [note, setNote] = useState(mine?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await api.api.v1.submissions[":id"]["my-review"].$put({
        param: { id: detail.id },
        json: { score, note: note.trim() || null },
      });
      if (res.ok) {
        onChange((await res.json()) as SubmissionDetail);
        setMessage("Saved.");
      } else {
        setMessage(await errorMessage(res));
      }
    } catch {
      setMessage("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-navy">
          <h2>My review</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div role="radiogroup" aria-label="My score" className="flex gap-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <Button
              key={value}
              type="button"
              role="radio"
              aria-checked={score === value}
              size="icon"
              variant={score === value ? "default" : "outline"}
              className="rounded-full"
              onClick={() => setScore(score === value ? null : value)}
            >
              {value}
            </Button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="my-review-note">Notes</Label>
          <Textarea
            id="my-review-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={4}
            maxLength={5000}
          />
        </div>
        <Button type="button" onClick={save} disabled={saving} className="w-full">
          {saving ? "Saving…" : "Save review"}
        </Button>
        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}
        <p className="text-xs text-muted-foreground">Only exec can see scores and notes.</p>
      </CardContent>
    </Card>
  );
}

function StatusControl({
  detail,
  onChange,
  isSuperuser,
}: {
  detail: SubmissionDetail;
  onChange: (detail: SubmissionDetail) => void;
  isSuperuser: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setStatus = async (status: (typeof EXEC_STATUSES)[number]) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.api.v1.submissions[":id"].status.$put({
        param: { id: detail.id },
        json: { status },
      });
      if (res.ok) onChange((await res.json()) as SubmissionDetail);
      else setError(await errorMessage(res));
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-navy">
          <h2>Exec decision</h2>
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Applied → Interviewed → Selected / Not selected
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {detail.decisionsLocked ? (
          <p className="text-sm text-muted-foreground">
            Locked: Exec round done has been pressed. Final status:{" "}
            <strong>{STATUS_LABELS[detail.status]}</strong>.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {EXEC_STATUSES.map((status) => (
              <Button
                key={status}
                type="button"
                size="sm"
                variant={detail.status === status ? "default" : "outline"}
                className="rounded-full"
                disabled={busy}
                aria-pressed={detail.status === status}
                onClick={() => setStatus(status)}
              >
                {STATUS_LABELS[status]}
              </Button>
            ))}
          </div>
        )}
        {detail.status === "selected" && !detail.decisionsLocked && (
          <p className="text-xs text-muted-foreground">
            A superuser assigns their exec position. Their account invite goes out at Exec round
            done. Moving them back removes any exec position they were given.
          </p>
        )}
        {detail.status === "selected" && detail.memberId && isSuperuser && (
          <ExecPositionAssigner memberId={detail.memberId} semesterId={detail.semesterId} />
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
