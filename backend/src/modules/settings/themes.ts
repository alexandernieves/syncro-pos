/**
 * Colour themes saved on the server, so they follow the business and not the computer:
 * one for the whole business, one per branch (optional), and one per cashier that only
 * changes the POS. Kept in Setting.themes.
 */
export const THEME_IDS = ['syncro', 'oscuro', 'atardecer', 'navidad', 'santa', 'minimarket-ph'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/**
 * Exclusive custom themes locked to specific client accounts / businesses by normalized email.
 * Any account outside this allow-list cannot select, save, or load them.
 */
export const EXCLUSIVE_THEME_EMAILS: Partial<Record<ThemeId, readonly string[]>> = {
  'minimarket-ph': ['paholamazabarroso@gmail.com'],
};

export type SavedThemes = {
  business: ThemeId | null;
  branches: Record<string, ThemeId>;
  pos: Record<string, ThemeId>;
};

const isTheme = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);

export function isExclusiveThemeAllowed(
  theme: ThemeId | null | undefined,
  emails: (string | null | undefined)[],
): boolean {
  if (!theme) return true;
  const allowList = EXCLUSIVE_THEME_EMAILS[theme];
  if (!allowList || allowList.length === 0) return true;
  const normalized = new Set(emails.map((e) => (e || '').trim().toLowerCase()).filter(Boolean));
  return allowList.some((allowed) => normalized.has(allowed.trim().toLowerCase()));
}

const map = (v: unknown) => {
  const out: Record<string, ThemeId> = {};
  if (v && typeof v === 'object') for (const [k, t] of Object.entries(v)) if (isTheme(t) && k.length <= 64) out[k] = t;
  return out;
};

export function normalizeThemes(raw: unknown): SavedThemes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as any;
  return { business: isTheme(r.business) ? r.business : null, branches: map(r.branches), pos: map(r.pos) };
}

export function sanitizeThemesForEmails(
  raw: unknown,
  emails: (string | null | undefined)[],
): SavedThemes {
  const clean = normalizeThemes(raw);
  const ok = (t: ThemeId | null) => (t && isExclusiveThemeAllowed(t, emails) ? t : null);
  const branches: Record<string, ThemeId> = {};
  for (const [k, v] of Object.entries(clean.branches)) {
    if (isExclusiveThemeAllowed(v, emails)) branches[k] = v;
  }
  const pos: Record<string, ThemeId> = {};
  for (const [k, v] of Object.entries(clean.pos)) {
    if (isExclusiveThemeAllowed(v, emails)) pos[k] = v;
  }
  return { business: ok(clean.business), branches, pos };
}

export { isTheme };
