"use client";

import { useRef, useState, useTransition } from "react";
import { X } from "lucide-react";
import { addContactTag, removeContactTag } from "@/app/actions/contacts";
import { Badge } from "@/components/ui/badge";

type TagOption = { id: string; name: string };

// Chip list + a small inline text input, matching the plain-input (not the
// full Combobox) convention — a contact rarely carries more than a handful
// of tags, so an always-visible dropdown of every existing tag name would
// be more chrome than the feature needs. Enter/comma adds whatever's typed
// (new or existing, case-insensitively reused — see addContactTag);
// clicking a suggestion adds that exact name. Reads straight from the
// `tags` prop rather than keeping its own copy — same as
// LifecycleStageSelect elsewhere, the server action's revalidatePath
// refreshes the parent page's props after each add/remove.
export function TagInput({
  contactId,
  tags,
  allTagNames,
}: {
  contactId: string;
  tags: TagOption[];
  allTagNames: string[];
}) {
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const appliedNames = new Set(tags.map((tag) => tag.name.toLowerCase()));
  const q = query.trim().toLowerCase();
  const suggestions = allTagNames
    .filter((name) => !appliedNames.has(name.toLowerCase()) && (!q || name.toLowerCase().includes(q)))
    .slice(0, 8);

  function addTag(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(null);
    setQuery("");
    setOpen(false);
    startTransition(async () => {
      const result = await addContactTag(contactId, trimmed);
      if (result?.error) setError(result.error);
    });
  }

  function handleRemove(tagId: string) {
    setError(null);
    startTransition(() => {
      void removeContactTag(contactId, tagId);
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((tag) => (
          <Badge key={tag.id} className="gap-1 pr-1">
            {tag.name}
            <button
              type="button"
              onClick={() => handleRemove(tag.id)}
              disabled={pending}
              aria-label={`Remove ${tag.name} tag`}
              className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={pending}
            placeholder="Add a tag…"
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            // Delayed so a suggestion's onMouseDown (which preventDefault()s
            // to avoid blur stealing the click) still has a mounted list to
            // click into.
            onBlur={() => setTimeout(() => setOpen(false), 100)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                addTag(query);
              } else if (event.key === "Backspace" && query === "" && tags.length > 0) {
                handleRemove(tags[tags.length - 1].id);
              }
            }}
            className="h-7 w-28 rounded-md border-0 bg-transparent px-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:text-slate-300"
          />
          {open && suggestions.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-48 w-40 overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-xs shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
              {suggestions.map((name) => (
                <li key={name}>
                  <button
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      addTag(name);
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-indigo-50 dark:text-slate-300 dark:hover:bg-neutral-800"
                  >
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {error && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}
