"use client";

import React, { useMemo, useState } from "react";
import {
  filterVisibleAnswers,
  isSectionVisible,
  validateAnswers,
  type FormDefinition,
  type FormField,
  type FormSection,
  type ValidationErrors,
} from "@internal-tool/shared";

interface FormRendererProps {
  definition: FormDefinition;
  // "paged" shows one visible section at a time with Back/Next (the public applications,
  // Figma Fa26 wireframes); "all" shows every section at once.
  mode?: "all" | "paged";
  // Called with the visible answers once they pass validation. Without it, the
  // renderer shows the validated payload (the /dev/forms sandbox).
  onSubmit?: (answers: Record<string, unknown>) => void | Promise<void>;
  // Field errors from the server, keyed by field id.
  serverErrors?: ValidationErrors;
  submitting?: boolean;
  submitLabel?: string;
  // Shown above the submit button on the last page (e.g. Turnstile and the honeypot).
  footer?: React.ReactNode;
}

const SUPPORTED_TYPES = new Set([
  "short_text",
  "long_text",
  "email",
  "url",
  "number",
  "select",
  "multi_select",
]);

// Selects with this many options or fewer render as pill buttons, like the track
// choice in the Figma wireframe.
const MAX_PILL_OPTIONS = 4;

// What applicants see for an option; the stored value can be a database enum value.
function optionLabel(field: FormField, option: string) {
  return field.optionLabels?.[option] ?? option;
}

function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function FormRenderer({
  definition,
  mode = "all",
  onSubmit,
  serverErrors,
  submitting = false,
  submitLabel = "Submit",
  footer,
}: FormRendererProps) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submittedPayload, setSubmittedPayload] = useState<Record<string, unknown> | null>(null);
  const [page, setPage] = useState(0);

  const visibleSections = useMemo(
    () => definition.sections.filter((section) => isSectionVisible(section, answers)),
    [definition, answers]
  );
  const lastPage = Math.max(visibleSections.length - 1, 0);
  const currentPage = Math.min(page, lastPage);
  const shownSections =
    mode === "paged" ? visibleSections.slice(currentPage, currentPage + 1) : visibleSections;
  const isLastPage = mode === "all" || currentPage === lastPage;

  // When a new set of server errors arrives, show them, and in paged mode jump to the
  // first page that has one. Done during render rather than in an effect.
  const [shownServerErrors, setShownServerErrors] = useState(serverErrors);
  if (serverErrors !== shownServerErrors) {
    setShownServerErrors(serverErrors);
    if (serverErrors && Object.keys(serverErrors).length > 0) {
      setErrors(serverErrors);
      if (mode === "paged") {
        const index = visibleSections.findIndex((section) =>
          section.fields.some((field) => field.id in serverErrors)
        );
        if (index >= 0) setPage(index);
      }
    }
  }

  const handleFieldChange = (fieldId: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    if (errors[fieldId]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldId];
        return next;
      });
    }
  };

  const validateSections = (sections: FormSection[]) =>
    validateAnswers({ ...definition, sections }, answers);

  const handleNext = () => {
    const section = visibleSections[currentPage];
    if (!section) return;
    const result = validateSections([section]);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setPage(currentPage + 1);
    window.scrollTo?.({ top: 0 });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isLastPage) {
      handleNext();
      return;
    }
    const result = validateAnswers(definition, answers);
    if (!result.success) {
      setErrors(result.errors);
      setSubmittedPayload(null);
      if (mode === "paged") {
        const index = visibleSections.findIndex((section) =>
          section.fields.some((field) => field.id in result.errors)
        );
        if (index >= 0) setPage(index);
      }
      return;
    }
    setErrors({});
    const cleanedAnswers = filterVisibleAnswers(definition, answers);
    if (onSubmit) {
      await onSubmit(cleanedAnswers);
    } else {
      setSubmittedPayload(cleanedAnswers);
    }
  };

  const renderFieldInput = (field: FormField) => {
    if (!SUPPORTED_TYPES.has(field.type)) {
      return (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
          Field type &ldquo;{field.type}&rdquo; is not supported yet.
        </div>
      );
    }

    const answer = answers[field.id];
    const value = typeof answer === "string" || typeof answer === "number" ? String(answer) : "";
    const hasError = Boolean(errors[field.id]);
    const errorId = `${field.id}-error`;
    const baseClasses =
      "mt-1 block w-full rounded-lg border px-3.5 py-2.5 text-base text-neutral-900 transition-colors focus:outline-none";
    const statusClasses = hasError
      ? "border-red-500 focus:border-red-500 focus:ring-1 focus:ring-red-500"
      : "border-neutral-300 focus:border-navy focus:ring-1 focus:ring-navy";

    const commonProps = {
      id: field.id,
      name: field.id,
      required: field.required,
      "aria-required": field.required,
      "aria-invalid": hasError,
      "aria-describedby": hasError ? errorId : undefined,
      className: `${baseClasses} ${statusClasses}`,
    };

    if (field.type === "short_text" || field.type === "email" || field.type === "url") {
      return (
        <input
          {...commonProps}
          type={field.type === "short_text" ? "text" : field.type}
          maxLength={field.maxLength}
          value={value}
          onChange={(e) => handleFieldChange(field.id, e.target.value)}
        />
      );
    }

    if (field.type === "number") {
      return (
        <input
          {...commonProps}
          type="number"
          inputMode="numeric"
          min={field.min}
          max={field.max}
          step={field.integer ? 1 : "any"}
          value={value}
          // Stored as a number, or left unanswered when the box is empty.
          onChange={(e) =>
            handleFieldChange(field.id, e.target.value === "" ? undefined : Number(e.target.value))
          }
        />
      );
    }

    if (field.type === "long_text") {
      return (
        <>
          <textarea
            {...commonProps}
            rows={4}
            maxLength={field.maxLength}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
          />
          {field.maxWords && (
            <p
              className={`mt-1 text-right text-xs ${
                countWords(value) > field.maxWords ? "text-red-600" : "text-neutral-500"
              }`}
              aria-live="polite"
            >
              {countWords(value)} / {field.maxWords} words
            </p>
          )}
        </>
      );
    }

    if (field.type === "multi_select") {
      const selected = Array.isArray(answer) ? (answer as string[]) : [];
      return (
        <div
          role="group"
          aria-labelledby={`${field.id}-label`}
          aria-describedby={hasError ? errorId : undefined}
          className="mt-2 space-y-2"
        >
          {field.options?.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm text-neutral-800">
              <input
                type="checkbox"
                name={field.id}
                value={option}
                checked={selected.includes(option)}
                onChange={(e) =>
                  handleFieldChange(
                    field.id,
                    e.target.checked
                      ? [...selected, option]
                      : selected.filter((item) => item !== option)
                  )
                }
                className="h-4 w-4 rounded border-neutral-300 accent-navy"
              />
              {optionLabel(field, option)}
            </label>
          ))}
        </div>
      );
    }

    if (field.type === "select" && (field.options?.length ?? 0) <= MAX_PILL_OPTIONS) {
      return (
        <div
          role="radiogroup"
          aria-labelledby={`${field.id}-label`}
          aria-describedby={hasError ? errorId : undefined}
          className="mt-2 flex flex-wrap gap-2"
        >
          {field.options?.map((option) => {
            const checked = value === option;
            return (
              <label
                key={option}
                className={`cursor-pointer rounded-full border px-4 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-navy ${
                  checked
                    ? "border-navy bg-navy text-white"
                    : "border-neutral-400 text-neutral-800 hover:bg-neutral-50"
                }`}
              >
                <input
                  type="radio"
                  name={field.id}
                  value={option}
                  checked={checked}
                  onChange={() => handleFieldChange(field.id, option)}
                  className="sr-only"
                />
                {optionLabel(field, option)}
              </label>
            );
          })}
        </div>
      );
    }

    if (field.type === "select") {
      return (
        <select
          {...commonProps}
          value={value}
          onChange={(e) => handleFieldChange(field.id, e.target.value)}
        >
          <option value="">Select an option</option>
          {field.options?.map((option) => (
            <option key={option} value={option}>
              {optionLabel(field, option)}
            </option>
          ))}
        </select>
      );
    }

    return null;
  };

  const usesGroupLabel = (field: FormField) =>
    field.type === "multi_select" ||
    (field.type === "select" && (field.options?.length ?? 0) <= MAX_PILL_OPTIONS);

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {mode === "paged" && visibleSections.length > 1 && (
        <p className="text-sm text-neutral-500" aria-live="polite">
          Step {currentPage + 1} of {visibleSections.length}
        </p>
      )}
      {shownSections.map((section) => (
        <fieldset
          key={section.id}
          className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm md:p-8"
        >
          <legend className="px-2 text-lg font-semibold text-navy">{section.title}</legend>
          <div className="mt-4 space-y-5">
            {section.fields.map((field) => {
              const errorId = `${field.id}-error`;
              const required = field.required && (
                <span className="ml-1 text-red-500" aria-hidden="true">
                  *
                </span>
              );
              return (
                <div key={field.id}>
                  {usesGroupLabel(field) ? (
                    // A group of options has no single input for a <label> to point at.
                    <p
                      id={`${field.id}-label`}
                      className="block text-sm font-medium text-neutral-800"
                    >
                      {field.label}
                      {required}
                    </p>
                  ) : (
                    <label
                      htmlFor={field.id}
                      className="block text-sm font-medium text-neutral-800"
                    >
                      {field.label}
                      {required}
                    </label>
                  )}
                  {renderFieldInput(field)}
                  {errors[field.id] && (
                    <p id={errorId} className="mt-1 text-xs text-red-600" role="alert">
                      {errors[field.id]}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      {isLastPage && footer}

      <div className="flex gap-3">
        {mode === "paged" && currentPage > 0 && (
          <button
            type="button"
            onClick={() => setPage(currentPage - 1)}
            className="rounded-lg border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 focus:ring-2 focus:ring-navy focus:ring-offset-2 focus:outline-none"
          >
            Back
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="flex-1 rounded-lg bg-navy px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy/90 focus:ring-2 focus:ring-navy focus:ring-offset-2 focus:outline-none disabled:opacity-60"
        >
          {!isLastPage ? "Next" : submitting ? "Submitting…" : submitLabel}
        </button>
      </div>

      {submittedPayload && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4">
          <h4 className="text-sm font-semibold text-emerald-900">Validated Answers Payload</h4>
          <pre className="mt-2 overflow-x-auto text-xs text-emerald-800">
            {JSON.stringify(submittedPayload, null, 2)}
          </pre>
        </div>
      )}
    </form>
  );
}
