const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True if `text` contains @name (case-insensitive, on a word boundary). */
export function mentionsName(text: string, name: string | undefined | null): boolean {
  if (!name || !text.includes("@")) return false;
  return new RegExp(`(^|[^\\w])@${esc(name)}(?![\\w])`, "i").test(text);
}

/** The "@partial" being typed at the end of the draft, or null. */
export function activeMentionQuery(draft: string): string | null {
  const m = draft.match(/(^|\s)@([^\s@]{0,30})$/);
  return m ? m[2] : null;
}

export function applyMention(draft: string, name: string): string {
  return draft.replace(/(^|\s)@([^\s@]{0,30})$/, (_all, pre: string) => `${pre}@${name} `);
}
