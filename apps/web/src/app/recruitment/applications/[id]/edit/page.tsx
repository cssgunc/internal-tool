"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import type { SubmissionDetail, ValidationErrors } from "@internal-tool/shared";
import { FormRenderer } from "@/components/FormRenderer";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api-errors";

// Exec correct an application's answers (TDD 2.3 Reviewing Applications). Every edit is
// recorded in the audit log with old and new values by PATCH /submissions/:id.
export default function EditApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<ValidationErrors | undefined>();
  const [saving, setSaving] = useState(false);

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

  const save = async (visible: Record<string, unknown>) => {
    if (!detail) return;
    // Send every field, with null for the ones left empty, so clearing an answer removes
    // it instead of keeping the old value.
    const answers: Record<string, unknown> = {};
    for (const section of detail.definition.sections) {
      for (const field of section.fields) answers[field.id] = visible[field.id] ?? null;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await api.api.v1.submissions[":id"].$patch({ param: { id }, json: { answers } });
      if (res.ok) {
        router.push(`/recruitment/applications/${id}`);
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string; fields?: ValidationErrors };
      } | null;
      if (body?.error?.fields) setServerErrors(body.error.fields);
      setError(body?.error?.message ?? "Couldn't save the changes.");
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Button asChild variant="link" className="px-0">
        <Link href={`/recruitment/applications/${id}`}>← Back to the application</Link>
      </Button>
      <h1 className="mt-2 text-2xl font-bold text-navy">
        Edit answers{detail && `: ${detail.firstName} ${detail.lastName}`}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Corrections are saved to the audit log with the old and new values.
      </p>

      {error && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!detail && !error && (
        <p role="status" className="mt-6 text-sm text-muted-foreground">
          Loading application…
        </p>
      )}
      {detail && (
        <div className="mt-6">
          <FormRenderer
            definition={detail.definition}
            initialAnswers={detail.answers}
            onSubmit={save}
            serverErrors={serverErrors}
            submitting={saving}
            submitLabel="Save changes"
          />
        </div>
      )}
    </main>
  );
}
