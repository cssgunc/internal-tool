"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { PublicFormKey, PublicFormResponse, ValidationErrors } from "@internal-tool/shared";
import { api } from "@/lib/api";
import { FormRenderer } from "./FormRenderer";
import { PublicStatusCard } from "./PublicStatusCard";
import { Turnstile, type TurnstileRef } from "./Turnstile";

type State =
  | { status: "loading" }
  | { status: "closed" }
  | { status: "error"; message: string }
  | { status: "open"; form: PublicFormResponse }
  | { status: "submitted"; overwrote: boolean };

const INTROS: Record<PublicFormKey, { heading: string; blurb: string }> = {
  new_member: {
    heading: "Join CSSG!",
    blurb: "Apply to join CSSG on a project team, the education team, or both.",
  },
  exec: {
    heading: "Apply for Exec",
    blurb: "Apply for a position on the CSSG executive team. Keep each answer under 150 words.",
  },
};

const buttonClass =
  "rounded-lg bg-navy px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy/90 focus:ring-2 focus:ring-navy focus:ring-offset-2 focus:outline-none";

// A public application (TDD 2.3 Forms): loads the open form, renders it a section at a
// time, and submits it with Turnstile and the honeypot (TDD 3 Public Forms).
export function ApplicationForm({ formKey }: { formKey: PublicFormKey }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [serverErrors, setServerErrors] = useState<ValidationErrors | undefined>();
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const turnstileRef = useRef<TurnstileRef>(null);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await api.api.v1.public.forms[":key"].$get({ param: { key: formKey } });
        if (ignore) return;
        if (res.ok) setState({ status: "open", form: (await res.json()) as PublicFormResponse });
        else if (res.status === 404) setState({ status: "closed" });
        else setState({ status: "error", message: "We couldn't load the application." });
      } catch {
        if (!ignore) {
          setState({
            status: "error",
            message: "Unable to connect. Check your internet connection and try again.",
          });
        }
      }
    })();
    return () => {
      ignore = true;
    };
  }, [formKey, attempt]);

  const resetTurnstile = () => {
    setTurnstileToken("");
    turnstileRef.current?.reset();
  };

  const submit = async (answers: Record<string, unknown>) => {
    setGeneralError(null);
    if (!turnstileToken) {
      setGeneralError("Please complete the verification below.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.api.v1.public.forms[":key"].submissions.$post({
        param: { key: formKey },
        json: { answers, turnstileToken, website },
      });
      if (res.ok) {
        const body = (await res.json()) as { overwrote: boolean };
        setState({ status: "submitted", overwrote: body.overwrote });
        return;
      }
      resetTurnstile();
      if (res.status === 403) {
        setState({ status: "closed" });
      } else if (res.status === 429) {
        setGeneralError("Too many attempts. Please wait a moment and try again.");
      } else {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string; fields?: Record<string, string> };
        } | null;
        const fields = body?.error?.fields;
        if (fields?.turnstileToken) setGeneralError(fields.turnstileToken);
        else if (fields) setServerErrors(fields);
        setGeneralError((current) => current ?? body?.error?.message ?? "Something went wrong.");
      }
    } catch {
      resetTurnstile();
      setGeneralError("Couldn't submit. Check your internet connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const intro = INTROS[formKey];

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-xl">
        {state.status === "loading" && (
          <p role="status" className="py-16 text-center text-sm text-neutral-600">
            Loading application…
          </p>
        )}

        {state.status === "closed" && (
          <PublicStatusCard tone="closed" title="Applications are closed">
            <p>
              This application isn&apos;t open right now. Join the Interested list to hear when it
              opens.
            </p>
            <div className="mt-6">
              <Link href="/checkin" className={buttonClass}>
                Join the Interested list
              </Link>
            </div>
          </PublicStatusCard>
        )}

        {state.status === "error" && (
          <PublicStatusCard
            tone="error"
            title="Something went wrong"
            actions={
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setState({ status: "loading" });
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            }
          >
            <p>{state.message}</p>
          </PublicStatusCard>
        )}

        {state.status === "submitted" && (
          <PublicStatusCard tone="success" title="Application submitted">
            <p>
              {state.overwrote
                ? "We updated your earlier application with these answers."
                : "Thanks for applying! We'll email you once decisions are made."}{" "}
              You can resubmit until applications close; your latest answers replace earlier ones.
            </p>
          </PublicStatusCard>
        )}

        {state.status === "open" && (
          <>
            <div className="mb-6">
              <h1 className="text-3xl font-bold tracking-tight text-navy">{intro.heading}</h1>
              <p className="mt-2 text-sm text-neutral-600">{intro.blurb}</p>
              {state.form.closesAt && (
                <p className="mt-1 text-sm text-neutral-500">
                  Closes {new Date(state.form.closesAt).toLocaleString()}
                </p>
              )}
            </div>
            {generalError && (
              <div
                role="alert"
                className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
              >
                {generalError}
              </div>
            )}
            <FormRenderer
              definition={state.form.definition}
              mode="paged"
              onSubmit={submit}
              serverErrors={serverErrors}
              submitting={submitting}
              submitLabel="Submit application"
              footer={
                <>
                  <div aria-hidden="true" style={{ display: "none" }}>
                    <label htmlFor="website">Website (leave blank)</label>
                    <input
                      id="website"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>
                  <Turnstile
                    ref={turnstileRef}
                    onSuccess={setTurnstileToken}
                    onExpire={() => setTurnstileToken("")}
                    onError={() => setTurnstileToken("")}
                  />
                </>
              }
            />
          </>
        )}
      </div>
    </main>
  );
}
