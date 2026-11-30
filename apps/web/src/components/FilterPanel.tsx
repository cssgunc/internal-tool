"use client";

import { useState } from "react";

export type FilterGroup = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

// The filter dropdown from the Fa26 style guide: pill groups, Clear all, Done/Cancel.
// One value per group; picking the selected pill again clears it.
export function FilterPanel({
  groups,
  value,
  onApply,
  onClose,
}: {
  groups: FilterGroup[];
  value: Record<string, string | undefined>;
  onApply: (next: Record<string, string | undefined>) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <div
      role="dialog"
      aria-label="Filter"
      className="absolute top-full right-0 z-20 mt-2 w-80 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lg"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-navy">Filter</h2>
        <button
          type="button"
          onClick={() => setDraft({})}
          className="text-xs text-neutral-600 hover:underline"
        >
          Clear all
        </button>
      </div>
      <div className="mt-3 space-y-4">
        {groups.map((group) => (
          <fieldset key={group.key}>
            <legend className="text-sm font-medium text-neutral-800">{group.label}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.options.map((option) => {
                const selected = draft[group.key] === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        [group.key]: selected ? undefined : option.value,
                      }))
                    }
                    className={`rounded-full border px-3 py-1 text-sm ${
                      selected
                        ? "border-navy bg-navy text-white"
                        : "border-neutral-400 text-neutral-800 hover:bg-neutral-50"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onApply(draft)}
        className="mt-5 w-full rounded-full bg-navy py-2 text-sm font-semibold text-white hover:bg-navy/90"
      >
        Done
      </button>
      <button
        type="button"
        onClick={onClose}
        className="mt-2 w-full py-1 text-xs text-neutral-600 hover:underline"
      >
        Cancel
      </button>
    </div>
  );
}
