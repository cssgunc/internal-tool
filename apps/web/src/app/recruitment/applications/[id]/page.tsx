"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { isSectionVisible, type FormField, type SubmissionDetail } from "@internal-tool/shared";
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
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      </main>
    );
  }
  if (!detail) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <p role="status" className="text-sm text-neutral-600">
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
        <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
          {STATUS_LABELS[detail.status]}
        </span>
        {detail.attended && (
          <span className="rounded-full bg-teal/20 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
            ✓ Attended interest meeting
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-neutral-600">
        {detail.formTitle} · {detail.email}
        {detail.track && ` · ${TRACK_LABELS[detail.track]}`}
        {detail.rolePreference && ` · prefers ${ROLE_LABELS[detail.rolePreference]}`}
      </p>

      {detail.isOutdated && (
        <div
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          This application is from an earlier semester, so its information may be out of date.
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {sections.map((section) => (
            <section
              key={section.id}
              className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
            >
              <h2 className="font-semibold text-navy">{section.title}</h2>
              <dl className="mt-3 space-y-3">
                {section.fields
                  .filter((field) => detail.answers[field.id] !== undefined)
                  .map((field) => (
                    <div key={field.id}>
                      <dt className="text-sm font-medium text-neutral-500">{field.label}</dt>
                      <dd className="mt-0.5 text-sm whitespace-pre-wrap text-neutral-900">
                        {formatAnswer(field, detail.answers[field.id])}
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          ))}
        </div>

        <aside className="space-y-4">
          {detail.formKey === "exec" && <StatusControl detail={detail} onChange={setDetail} />}
          {/* Remounts once /me loads, so the form starts from my saved note. */}
          <MyReview key={myId ?? "me"} detail={detail} myId={myId} onChange={setDetail} />
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-navy">
              All reviews
              {detail.averageScore !== null && (
                <span className="ml-2 text-sm font-normal text-neutral-500">
                  avg {detail.averageScore}
                </span>
              )}
            </h2>
            {detail.reviews.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">No reviews yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {detail.reviews.map((review) => (
                  <li key={review.reviewerId} className="text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-neutral-800">{review.reviewerName}</span>
                      <span className="font-semibold text-navy">{review.score ?? "—"}/5</span>
                    </div>
                    {review.note && (
                      <p className="mt-0.5 whitespace-pre-wrap text-neutral-600">{review.note}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

function BackLink() {
  return (
    <Link href="/recruitment/applications" className="text-sm text-neutral-600 hover:underline">
      ← Applications
    </Link>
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
    <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-navy">My review</h2>
      <div role="radiogroup" aria-label="My score" className="mt-3 flex gap-2">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={score === value}
            onClick={() => setScore(score === value ? null : value)}
            className={`h-9 w-9 rounded-full border text-sm font-semibold ${
              score === value
                ? "border-navy bg-navy text-white"
                : "border-neutral-300 text-neutral-800 hover:bg-neutral-50"
            }`}
          >
            {value}
          </button>
        ))}
      </div>
      <label className="mt-3 block text-sm font-medium text-neutral-800">
        Notes
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={4}
          maxLength={5000}
          className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-navy focus:ring-1 focus:ring-navy focus:outline-none"
        />
      </label>
      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="mt-3 w-full rounded-lg bg-navy py-2 text-sm font-semibold text-white hover:bg-navy/90 disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save review"}
      </button>
      {message && (
        <p role="status" className="mt-2 text-sm text-neutral-600">
          {message}
        </p>
      )}
      <p className="mt-2 text-xs text-neutral-500">Only exec can see scores and notes.</p>
    </section>
  );
}

function StatusControl({
  detail,
  onChange,
}: {
  detail: SubmissionDetail;
  onChange: (detail: SubmissionDetail) => void;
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
    <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-navy">Exec decision</h2>
      <p className="mt-1 text-xs text-neutral-500">
        Applied → Interviewed → Selected / Not selected
      </p>
      {detail.decisionsLocked ? (
        <p className="mt-3 text-sm text-neutral-600">
          Locked: Exec round done has been pressed. Final status:{" "}
          <strong>{STATUS_LABELS[detail.status]}</strong>.
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {EXEC_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              disabled={busy}
              aria-pressed={detail.status === status}
              onClick={() => setStatus(status)}
              className={`rounded-full border px-3 py-1 text-sm ${
                detail.status === status
                  ? "border-navy bg-navy text-white"
                  : "border-neutral-400 text-neutral-800 hover:bg-neutral-50"
              }`}
            >
              {STATUS_LABELS[status]}
            </button>
          ))}
        </div>
      )}
      {detail.status === "selected" && !detail.decisionsLocked && (
        <p className="mt-3 text-xs text-neutral-600">
          A superuser assigns their exec position. Their account invite goes out at Exec round done.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
