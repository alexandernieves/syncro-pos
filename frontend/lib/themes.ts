/**
 * Syncro's colour themes. Each one is a set of colour tokens in globals.css under
 * html[data-syncro-theme="<id>"]; the default (the orange one) has no attribute at all, so it
 * stays exactly as it always was. Dark themes also set html[data-mode="dark"], which turns on
 * theme-dark.css: it re-colours the light colours written by hand in older screens.
 *
 * The owner saves the theme on the server for the whole business or for one branch; a cashier
 * can pick one of their own that only changes the POS. The browser keeps a copy (THEME_KEY and
 * POS_THEME_KEY) so the page paints with it before anything loads, and the app theme survives
 * signing out (the login screen keeps the last one).
 */
export type ThemeId = "syncro" | "oscuro" | "atardecer" | "navidad" | "santa" | "minimarket-ph";

export type SyncroTheme = {
  id: ThemeId;
  name: string;
  description: string;
  mode: "light" | "dark";
  /** Only offered in the Christmas season (Nov 1 – Jan 6, the same as the mascot's outfits). */
  seasonal?: boolean;
  /** Exclusive themes visible and selectable only for matching client accounts/businesses. */
  exclusiveTo?: string[];
  /** Colours for the preview card: frame, view, card, text, accent. */
  preview: { shell: string; background: string; card: string; text: string; muted: string; primary: string };
  /** Curated theme palette swatches offered in Configuración → Diseño de factura. */
  invoiceColors?: { label: string; color: string }[];
};

export const THEMES: SyncroTheme[] = [
  {
    id: "syncro",
    name: "Syncro",
    description: "El naranja de siempre sobre tonos hueso. Es el tema por defecto.",
    mode: "light",
    preview: { shell: "#E9E6E0", background: "#F7F5F0", card: "#FCFBF8", text: "#1A1815", muted: "#5F5B52", primary: "#F26B3A" },
    invoiceColors: [
      { label: "Naranja Syncro", color: "#F26B3A" },
      { label: "Azul", color: "#3B9AE8" },
      { label: "Esmeralda", color: "#2FB36D" },
      { label: "Ámbar", color: "#E8A72B" },
      { label: "Violeta", color: "#7C5CF0" },
      { label: "Carbón", color: "#1A1815" },
    ],
  },
  {
    id: "oscuro",
    name: "Noche",
    description: "Oscuro y cálido, descansa la vista en jornadas largas o de noche.",
    mode: "dark",
    preview: { shell: "#121110", background: "#1A1917", card: "#22201D", text: "#EEEAE3", muted: "#A29C91", primary: "#F26B3A" },
    invoiceColors: [
      { label: "Naranja Noche", color: "#F26B3A" },
      { label: "Azul", color: "#4FA7EE" },
      { label: "Esmeralda", color: "#3BC27A" },
      { label: "Ámbar", color: "#EDB23F" },
      { label: "Violeta", color: "#8C70F3" },
      { label: "Carbón", color: "#121110" },
    ],
  },
  {
    id: "atardecer",
    name: "Atardecer",
    description: "Oscuro suave en grises cálidos, con menos contraste que Noche.",
    mode: "dark",
    preview: { shell: "#25221F", background: "#2D2A26", card: "#35312D", text: "#F2EEE7", muted: "#B5AEA2", primary: "#EA6838" },
    invoiceColors: [
      { label: "Naranja Atardecer", color: "#EA6838" },
      { label: "Azul", color: "#5BAEF0" },
      { label: "Esmeralda", color: "#46C784" },
      { label: "Ámbar", color: "#F0B84A" },
      { label: "Violeta", color: "#957BF4" },
      { label: "Grafito", color: "#25221F" },
    ],
  },
  {
    id: "navidad",
    name: "Navidad",
    description: "Crema y rojo navideño con toques de verde pino.",
    mode: "light",
    seasonal: true,
    preview: { shell: "#ECE4D6", background: "#FAF6EE", card: "#FFFCF6", text: "#2B1B17", muted: "#2E7A4E", primary: "#C3302C" },
    invoiceColors: [
      { label: "Rojo Navidad", color: "#C3302C" },
      { label: "Verde pino", color: "#2E7A4E" },
      { label: "Dorado", color: "#CF9F33" },
      { label: "Azul invierno", color: "#3A7FC0" },
      { label: "Ciruela", color: "#8A5CC2" },
    ],
  },
  {
    id: "santa",
    name: "Santa",
    description: "Nieve cayendo, el árbol de Navidad y el trineo de Santa en el menú, y bambalinas arriba. Los datos quedan sobre fondo claro.",
    mode: "light",
    seasonal: true,
    preview: { shell: "#0F3324", background: "#FBF7EF", card: "#FFFDF8", text: "#2B1B17", muted: "#A9C4B4", primary: "#C8262C" },
    invoiceColors: [
      { label: "Rojo Santa", color: "#C8262C" },
      { label: "Verde pino", color: "#2E7A4E" },
      { label: "Dorado", color: "#CF9F33" },
      { label: "Azul invierno", color: "#3A7FC0" },
      { label: "Noche pino", color: "#0D2C20" },
    ],
  },
  {
    id: "minimarket-ph",
    name: "Minimarket PH",
    description: "Edición exclusiva en azul noche profundo y dorado #F6D673, con acentos en magenta y cian para Minimarket PH.",
    mode: "dark",
    exclusiveTo: ["paholamazabarroso@gmail.com"],
    preview: { shell: "#050718", background: "#0B0E21", card: "#12162E", text: "#FEF6F0", muted: "#A8A6BC", primary: "#F6D673" },
    invoiceColors: [
      { label: "Dorado corona", color: "#F6D673" },
      { label: "Oro medio", color: "#DDB33F" },
      { label: "Ámbar melena", color: "#F9BB5A" },
      { label: "Magenta neón", color: "#D844AE" },
      { label: "Cian turquesa", color: "#53ADCC" },
      { label: "Púrpura cósmico", color: "#2E0742" },
      { label: "Azul noche", color: "#000424" },
    ],
  },
];

export const DEFAULT_THEME: ThemeId = "syncro";
export const THEME_KEY = "syncro-theme";
/** A cashier's own POS theme (cleared when they sign out) */
export const POS_THEME_KEY = "syncro-theme-pos";
/** Scoped owner email for the active business (`<businessId>|<email>`) so exclusive themes never leak across accounts. */
export const THEME_SCOPE_KEY = "syncro-theme-scope";
export const THEME_EVENT = "syncro-theme-change";

/** What the server keeps in Setting.themes */
export type SavedThemes = { business: ThemeId | null; branches: Record<string, ThemeId>; pos: Record<string, ThemeId> };

const OWNER_ROLES = ["ownerpos", "owner", "admin", "superadmin"];
export const isOwnerRole = (role?: string | null) => OWNER_ROLES.includes(String(role || "").toLowerCase());

export function isChristmasSeason(d = new Date()) {
  const m = d.getMonth();
  return m === 10 || m === 11 || (m === 0 && d.getDate() <= 6);
}

const normalizeEmail = (v?: string | null) => String(v || "").trim().toLowerCase();

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, id: string | null) => {
  try {
    const keepDefault = key === POS_THEME_KEY;
    if (id && (keepDefault || id !== DEFAULT_THEME)) localStorage.setItem(key, id);
    else localStorage.removeItem(key);
  } catch {
    // storage blocked: still applied for this visit
  }
};

/** Stores the active business's owner email scoped by businessId so exclusive themes never bleed to other accounts. */
export function rememberThemeScope(businessId?: string | null, email?: string | null) {
  try {
    const e = normalizeEmail(email);
    if (businessId && e) localStorage.setItem(THEME_SCOPE_KEY, `${businessId}|${e}`);
    else localStorage.removeItem(THEME_SCOPE_KEY);
  } catch {
    // storage blocked
  }
}

function allowedEmails(): string[] {
  const emails: string[] = [];
  let currentBusinessId: string | null = null;
  try {
    const rawUser = localStorage.getItem("user") || sessionStorage.getItem("user");
    const u = rawUser ? JSON.parse(rawUser) : null;
    if (u?.email) emails.push(normalizeEmail(u.email));
    if (u?.businessId) currentBusinessId = String(u.businessId);
  } catch {
    // ignore malformed storage
  }
  const scope = read(THEME_SCOPE_KEY);
  if (scope) {
    const [scopedBiz, scopedEmail] = scope.split("|");
    // Only trust the cached business email if nobody is logged in yet (/login) OR it matches the current session's businessId
    if (scopedEmail && (!currentBusinessId || currentBusinessId === scopedBiz)) {
      emails.push(normalizeEmail(scopedEmail));
    }
  }
  return emails.filter(Boolean);
}

export function isThemeAllowed(t: SyncroTheme, extraEmails?: (string | null | undefined)[]) {
  if (!t.exclusiveTo?.length) return true;
  const current = new Set([...allowedEmails(), ...(extraEmails ?? []).map(normalizeEmail)].filter(Boolean));
  return t.exclusiveTo.some((allowed) => current.has(normalizeEmail(allowed)));
}

/** Themes that can be picked today (Christmas in season; exclusive ones only for their owner account). */
export function availableThemes(d = new Date(), extraEmails?: (string | null | undefined)[]) {
  const season = isChristmasSeason(d);
  return THEMES.filter((t) => (!t.seasonal || season) && isThemeAllowed(t, extraEmails));
}

const find = (id: string | null) => availableThemes().find((t) => t.id === id) ?? null;

/** The business's theme (dashboard and POS), as last known on this computer. */
export function storedTheme(): SyncroTheme {
  return find(read(THEME_KEY)) ?? THEMES[0];
}

/** A theme being tried in Temas before "Guardar" (only on this screen, never stored) */
let previewing: ThemeId | null = null;

/** The theme of a page: in the POS a cashier's own one wins. */
export function themeFor(path: string): SyncroTheme {
  if (previewing) return find(previewing) ?? THEMES[0];
  if (path.startsWith("/pos")) {
    const own = find(read(POS_THEME_KEY));
    if (own) return own;
  }
  return storedTheme();
}

/** A cashier's own POS theme, if they picked one. */
export const storedPosTheme = () => find(read(POS_THEME_KEY));

/**
 * Takes what the server says (after signing in or when it changes): the branch's theme, else the
 * business's; and for a cashier, their own POS theme. If the owner never saved one, the copy on
 * this computer stays as it was.
 */
export function adoptServerThemes(
  saved: SavedThemes | null | undefined,
  who: { userId?: string; role?: string; branchId?: string | null; businessId?: string | null; businessEmail?: string | null },
) {
  if (who.businessId || who.businessEmail) {
    rememberThemeScope(who.businessId, who.businessEmail);
  }
  if (saved) {
    const app = (who.branchId && saved.branches?.[who.branchId]) || saved.business;
    if (app) write(THEME_KEY, app);
    write(POS_THEME_KEY, who.userId ? saved.pos?.[who.userId] ?? null : null);
  }
  if (themedPath(window.location.pathname)) applyTheme(themeFor(window.location.pathname));
  window.dispatchEvent(new CustomEvent(THEME_EVENT));
}

/** Remembers a theme just saved on the server, so this computer shows it right away. */
export function rememberTheme(kind: "app" | "pos", id: ThemeId | null) {
  write(kind === "app" ? THEME_KEY : POS_THEME_KEY, id);
  if (themedPath(window.location.pathname)) applyTheme(themeFor(window.location.pathname));
  window.dispatchEvent(new CustomEvent(THEME_EVENT));
}

/** Puts the theme on the page right away (no reload). */
export function applyTheme(theme: SyncroTheme) {
  const html = document.documentElement;
  if (theme.id === DEFAULT_THEME) html.removeAttribute("data-syncro-theme");
  else html.setAttribute("data-syncro-theme", theme.id);
  if (theme.mode === "dark") html.setAttribute("data-mode", "dark");
  else html.removeAttribute("data-mode");
}

/** Shows a theme on screen without saving it (Temas, before "Guardar"); null goes back to the saved one. */
export function previewTheme(id: ThemeId | null) {
  previewing = id;
  applyTheme(themeFor(window.location.pathname));
  window.dispatchEvent(new CustomEvent(THEME_EVENT));
}

/**
 * Runs in <head> before the page paints, so a dark theme never flashes the light one first.
 * Kept as plain text: it can't import anything. The public pages (landing, sign-up, Syncro
 * Shop, the gym portal) keep their own look.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{
var p=location.pathname;
if(!(p.indexOf('/dashboard')===0||p.indexOf('/pos')===0||p.indexOf('/login')===0))return;
var id=(p.indexOf('/pos')===0&&localStorage.getItem('${POS_THEME_KEY}'))||localStorage.getItem('${THEME_KEY}');if(!id||id==='${DEFAULT_THEME}')return;
var themes=${JSON.stringify(Object.fromEntries(THEMES.map((t) => [t.id, { mode: t.mode, seasonal: !!t.seasonal, exclusiveTo: t.exclusiveTo ?? null }])))};
var t=themes[id];if(!t)return;
var d=new Date(),m=d.getMonth();if(t.seasonal&&!(m===10||m===11||(m===0&&d.getDate()<=6)))return;
if(t.exclusiveTo){
var ru=localStorage.getItem('user')||sessionStorage.getItem('user');
var u=ru?JSON.parse(ru):null;
var emails=[];
if(u&&u.email)emails.push(String(u.email).trim().toLowerCase());
var sc=localStorage.getItem('${THEME_SCOPE_KEY}');
if(sc){var pts=sc.split('|');if(pts[1]&&(!u||!u.businessId||String(u.businessId)===pts[0]))emails.push(pts[1].trim().toLowerCase());}
var ok=t.exclusiveTo.some(function(e){return emails.indexOf(String(e).trim().toLowerCase())!==-1;});
if(!ok)return;
}
var h=document.documentElement;h.setAttribute('data-syncro-theme',id);if(t.mode==='dark')h.setAttribute('data-mode','dark');
}catch(e){}})();`;

/** Pages that follow the chosen theme (the rest are public and keep their own look). */
export const themedPath = (p: string) => p.startsWith("/dashboard") || p.startsWith("/pos") || p.startsWith("/login");
