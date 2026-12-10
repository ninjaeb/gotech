"use client";

import { Select } from "@/components/ui/field";

// Same pattern as LifecycleStageFilterSelect — a plain <select> inside the
// search form, submitting on change via the form's own GET request so the
// server page re-fetches filtered by the new ?tag= query param.
export function TagFilterSelect({ defaultValue, tagNames }: { defaultValue?: string; tagNames: string[] }) {
  return (
    <Select
      name="tag"
      defaultValue={defaultValue ?? ""}
      onChange={(event) => event.currentTarget.form?.requestSubmit()}
      className="w-auto"
    >
      <option value="">All tags</option>
      {tagNames.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </Select>
  );
}
