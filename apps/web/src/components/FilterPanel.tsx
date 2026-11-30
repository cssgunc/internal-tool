"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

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
    <Card
      role="dialog"
      aria-label="Filter"
      className="absolute top-full right-0 z-20 mt-2 w-80 gap-0 p-5 shadow-lg"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-navy">Filter</h2>
        <Button type="button" variant="link" size="xs" onClick={() => setDraft({})}>
          Clear all
        </Button>
      </div>
      <div className="mt-3 space-y-4">
        {groups.map((group) => (
          <fieldset key={group.key}>
            <legend className="text-sm font-medium text-neutral-800">{group.label}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.options.map((option) => {
                const selected = draft[group.key] === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    className="rounded-full"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        [group.key]: selected ? undefined : option.value,
                      }))
                    }
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <Button type="button" className="mt-5 w-full rounded-full" onClick={() => onApply(draft)}>
        Done
      </Button>
      <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={onClose}>
        Cancel
      </Button>
    </Card>
  );
}
