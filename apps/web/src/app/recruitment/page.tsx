"use client";

import { useCallback, useEffect, useState } from "react";
import {
  RECRUITING_STAGE_COPY,
  recruitingStage,
  type FormSummary,
  type Semester,
} from "@internal-tool/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/datetime";
import { useMe } from "@/lib/use-me";

type Data = { semester: Semester; forms: FormSummary[]; interested: number };

const FORM_ORDER = ["new_member", "exec", "returning"];

// Recruiting overview (TDD 2.3 Recruiting Overview): the landing page of the Recruitment
// tab. Superusers open, close and reschedule forms here; other exec see it read-only.
export default function RecruitmentPage() {
  const me = useMe();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [semestersRes, formsRes, interestedRes] = await Promise.all([
        api.api.v1.semesters.$get({ query: { pageSize: "200" } }),
        api.api.v1.forms.$get({ query: {} }),
        api.api.v1["interest-checkins"].$get({ query: { pageSize: "1" } }),
      ]);
      if (!semestersRes.ok) return setError(await errorMessage(semestersRes));
      if (!formsRes.ok) return setError(await errorMessage(formsRes));
      if (!interestedRes.ok) return setError(await errorMessage(interestedRes));
      const semester = (await semestersRes.json()).items.find((s) => s.isCurrent);
      if (!semester)
        return setError("No semester is current. A superuser can set one on Semesters.");
      const forms = (await formsRes.json()).items.sort(
        (a, b) => FORM_ORDER.indexOf(a.key) - FORM_ORDER.indexOf(b.key)
      );
      setData({ semester, forms, interested: (await interestedRes.json()).total });
      setError(null);
    } catch {
      setError("Couldn't reach the server. Check your connection and refresh.");
    }
  }, []);

  useEffect(() => {
    // Loading data on mount; load() sets state after awaiting the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const isSuperuser = me.status === "ready" && me.me.accessRole === "superuser";

  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-bold text-navy">Recruitment</h1>
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <p role="status" className="text-sm text-neutral-600">
          Loading recruiting…
        </p>
      </main>
    );
  }

  const stage = recruitingStage(data.semester, data.forms);
  const copy = RECRUITING_STAGE_COPY[stage];
  const byKey = (key: string) => data.forms.find((form) => form.key === key);
  const unscored = data.forms.reduce((sum, form) => sum + form.unscoredCount, 0);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <header>
        <p className="text-sm font-medium text-neutral-500">Recruitment · {data.semester.name}</p>
        <h1 className="mt-1 text-2xl font-bold text-navy">Recruiting overview</h1>
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
            Current stage
          </p>
          <p className="mt-1 text-lg font-semibold text-navy" data-testid="stage">
            {copy.label}
          </p>
          <p className="mt-1 text-sm text-neutral-600">Next: {copy.next}</p>
        </div>
      </header>

      <section aria-labelledby="forms-heading">
        <h2 id="forms-heading" className="text-lg font-semibold text-navy">
          Forms
        </h2>
        {!isSuperuser && (
          <p className="mt-1 text-sm text-neutral-500">Only a superuser can open or close forms.</p>
        )}
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {data.forms.map((form) => (
            <FormCard key={form.id} form={form} editable={isSuperuser} onChanged={load} />
          ))}
        </div>
      </section>

      <section aria-labelledby="counts-heading">
        <h2 id="counts-heading" className="text-lg font-semibold text-navy">
          At a glance
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-4">
          <Tile label="Interested list" value={data.interested} />
          <Tile label="New-member applications" value={byKey("new_member")?.submissionCount ?? 0} />
          <Tile label="Exec applications" value={byKey("exec")?.submissionCount ?? 0} />
          <Tile label="Not scored yet" value={unscored} />
        </dl>
      </section>
    </main>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="mt-1 text-2xl font-bold text-navy">{value}</dd>
    </div>
  );
}

function FormCard({
  form,
  editable,
  onChanged,
}: {
  form: FormSummary;
  editable: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [opensAt, setOpensAt] = useState(toLocalInput(form.opensAt));
  const [closesAt, setClosesAt] = useState(toLocalInput(form.closesAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (body: { opensAt?: string | null; closesAt?: string | null }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.api.v1.forms[":id"].$patch({ param: { id: form.id }, json: body });
      if (!res.ok) {
        setError(await errorMessage(res));
        return;
      }
      setEditing(false);
      await onChanged();
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  const now = () => new Date().toISOString();

  return (
    <article
      className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
      aria-label={form.title}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-navy">{form.title}</h3>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            form.isOpen ? "bg-teal/25 text-teal-800" : "bg-neutral-100 text-neutral-600"
          }`}
        >
          {form.isOpen ? "Open" : "Closed"}
        </span>
      </div>
      <dl className="mt-3 space-y-1 text-sm text-neutral-600">
        <div className="flex justify-between gap-2">
          <dt>Opens</dt>
          <dd>{formatDateTime(form.opensAt)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Closes</dt>
          <dd>{form.closesAt ? formatDateTime(form.closesAt) : "When closed"}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Submissions</dt>
          <dd>{form.submissionCount}</dd>
        </div>
      </dl>

      {editable && !editing && (
        <div className="mt-4 flex flex-wrap gap-2">
          {form.isOpen ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => save({ closesAt: now() })}
              className="rounded-lg bg-navy px-3 py-1.5 text-sm font-semibold text-white hover:bg-navy/90 disabled:opacity-60"
            >
              Close now
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => save({ opensAt: now(), closesAt: null })}
              className="rounded-lg bg-navy px-3 py-1.5 text-sm font-semibold text-white hover:bg-navy/90 disabled:opacity-60"
            >
              Open now
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
          >
            Reschedule
          </button>
        </div>
      )}

      {editable && editing && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save({ opensAt: fromLocalInput(opensAt), closesAt: fromLocalInput(closesAt) });
          }}
        >
          <label className="block text-sm font-medium text-neutral-800">
            Opens
            <input
              type="datetime-local"
              value={opensAt}
              onChange={(e) => setOpensAt(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-neutral-800">
            Closes (optional)
            <input
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-navy px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-semibold text-neutral-800"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </article>
  );
}
