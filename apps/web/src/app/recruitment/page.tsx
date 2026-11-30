"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  RECRUITING_STAGE_COPY,
  recruitingStage,
  type FormSummary,
  type Semester,
} from "@internal-tool/shared";
import { EmailSendsCard } from "@/components/EmailSendsCard";
import { StageActions } from "@/components/StageActions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/datetime";
import { useMe } from "@/lib/use-me";

type Data = {
  semester: Semester;
  forms: FormSummary[];
  interested: number;
  tabs: { exec: number; project: number; education: number };
};

const TAB_KEYS = ["exec", "project", "education"] as const;

const FORM_ORDER = ["new_member", "exec", "returning"];

// Recruiting overview (TDD 2.3 Recruiting Overview): the landing page of the Recruitment
// tab. Superusers open, close and reschedule forms here; other exec see it read-only.
export default function RecruitmentPage() {
  const me = useMe();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [semestersRes, formsRes, interestedRes, ...tabResponses] = await Promise.all([
        api.api.v1.semesters.$get({ query: { pageSize: "200" } }),
        api.api.v1.forms.$get({ query: {} }),
        api.api.v1["interest-checkins"].$get({ query: { pageSize: "1" } }),
        // Applications per Applications-page tab; only the totals are used.
        ...TAB_KEYS.map((tab) => api.api.v1.submissions.$get({ query: { tab, pageSize: "1" } })),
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
      const totals = await Promise.all(
        tabResponses.map(async (res) => (res.ok ? (await res.json()).total : 0))
      );
      setData({
        semester,
        forms,
        interested: (await interestedRes.json()).total,
        tabs: { exec: totals[0] ?? 0, project: totals[1] ?? 0, education: totals[2] ?? 0 },
      });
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
  // The API only lets exec load this page, so any loaded viewer is exec or superuser.
  const isExec =
    me.status === "ready" && me.me.accessRole !== null && me.me.accessRole !== "project_member";

  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-bold text-navy">Recruitment</h1>
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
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
  const unscored = data.forms.reduce((sum, form) => sum + form.unscoredCount, 0);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <header>
        <p className="text-sm font-medium text-neutral-500">Recruitment · {data.semester.name}</p>
        <h1 className="mt-1 text-2xl font-bold text-navy">Recruiting overview</h1>
        <Card className="mt-4 px-5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Current stage
          </p>
          <p className="mt-1 text-lg font-semibold text-navy" data-testid="stage">
            {copy.label}
          </p>
          <p className="text-sm text-muted-foreground">Next: {copy.next}</p>
        </Card>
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

      <p>
        <Link
          href="/recruitment/applications"
          className="text-sm font-semibold text-navy hover:underline"
        >
          Review applications →
        </Link>
        {data.semester.execRoundDoneAt && (
          <Link
            href="/recruitment/project-round"
            className="ml-6 text-sm font-semibold text-navy hover:underline"
          >
            Project round →
          </Link>
        )}
      </p>

      <section aria-labelledby="counts-heading">
        <h2 id="counts-heading" className="text-lg font-semibold text-navy">
          At a glance
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-5">
          <Tile label="Interested list" value={data.interested} />
          <Tile label="Exec applications" value={data.tabs.exec} />
          <Tile label="Project applications" value={data.tabs.project} />
          <Tile label="Education applications" value={data.tabs.education} />
          <Tile label="Not scored yet" value={unscored} />
        </dl>
      </section>

      <StageActions
        semester={data.semester}
        stage={stage}
        isSuperuser={isSuperuser}
        isExec={isExec}
        onChanged={() => void load()}
      />
      {isSuperuser && (
        <EmailSendsCard
          semesterId={data.semester.id}
          refreshKey={`${data.semester.execRoundDoneAt}-${data.semester.recruitingDoneAt}`}
        />
      )}
    </main>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <Card className="gap-1 px-4 py-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-bold text-navy">{value}</dd>
    </Card>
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
    <Card role="article" aria-label={form.title} className="gap-0 px-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-navy">{form.title}</h3>
        <Badge
          variant={form.isOpen ? "default" : "secondary"}
          className={form.isOpen ? "bg-teal/25 text-teal-900" : undefined}
        >
          {form.isOpen ? "Open" : "Closed"}
        </Badge>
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
            <Button type="button" disabled={busy} onClick={() => save({ closesAt: now() })}>
              Close now
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy}
              onClick={() => save({ opensAt: now(), closesAt: null })}
            >
              Open now
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setEditing(true)}>
            Reschedule
          </Button>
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
          <div className="space-y-1.5">
            <Label htmlFor={`${form.id}-opens`}>Opens</Label>
            <Input
              id={`${form.id}-opens`}
              type="datetime-local"
              value={opensAt}
              onChange={(e) => setOpensAt(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${form.id}-closes`}>Closes (optional)</Label>
            <Input
              id={`${form.id}-closes`}
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Save
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}
