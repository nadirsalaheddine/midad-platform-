export type PaletteId = "nature" | "blush" | "sea" | "royal";

export type MapOrigin = "ai" | "local";

export type MindBranch = {
  heading: string;
  colorTheme: string;
  points: string[];
  focusTip: string;
};

export type SavedMap = {
  id: number;
  date: string;
  palette: PaletteId;
  origin: MapOrigin;
  title: string;
  summaryNote: string;
  branches: MindBranch[];
};

export type Profile = {
  name: string;
  email: string;
};

export const DEFAULT_PROFILE: Profile = { name: "طالب مِداد", email: "" };

const KEYS = {
  profile: "midad_student_profile",
  journal: "midad_student_journal",
  draftText: "midad_draft_text",
  draftInstruction: "midad_draft_instruction",
  draftImage: "midad_draft_image",
  palette: "midad_draft_palette",
  theme: "midad_theme",
} as const;

const PALETTES = new Set<PaletteId>(["nature", "blush", "sea", "royal"]);

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): boolean {
  try {
    storage()?.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(key: string) {
  try {
    storage()?.removeItem(key);
  } catch {
    /* ignore quota / private mode */
  }
}

function isPalette(value: unknown): value is PaletteId {
  return typeof value === "string" && PALETTES.has(value as PaletteId);
}

function asBranch(value: unknown): MindBranch | null {
  if (!value || typeof value !== "object") return null;
  const branch = value as Record<string, unknown>;
  const heading = typeof branch.heading === "string" ? branch.heading.slice(0, 160) : "";
  if (!heading) return null;
  const points = Array.isArray(branch.points)
    ? branch.points.filter((point): point is string => typeof point === "string").slice(0, 8)
    : [];
  return {
    heading,
    colorTheme: typeof branch.colorTheme === "string" ? branch.colorTheme.slice(0, 24) : "olive",
    points,
    focusTip: typeof branch.focusTip === "string" ? branch.focusTip.slice(0, 400) : "",
  };
}

export function loadProfile(): Profile {
  const raw = read(KEYS.profile);
  if (!raw) return DEFAULT_PROFILE;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return DEFAULT_PROFILE;
    const record = parsed as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim().slice(0, 80) : "";
    const email = typeof record.email === "string" ? record.email.trim().slice(0, 120) : "";
    return { name: name || DEFAULT_PROFILE.name, email };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: Profile) {
  write(KEYS.profile, JSON.stringify(profile));
}

export function loadJournal(): SavedMap[] {
  const raw = read(KEYS.journal);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const maps: SavedMap[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const title = typeof record.title === "string" ? record.title.slice(0, 180) : "";
      if (!title) continue;
      const branches = Array.isArray(record.branches)
        ? record.branches.map(asBranch).filter((branch): branch is MindBranch => branch !== null)
        : [];
      const id = typeof record.id === "number" && Number.isFinite(record.id) ? record.id : Date.now() + maps.length;
      maps.push({
        id,
        date: typeof record.date === "string" ? record.date.slice(0, 80) : "",
        palette: isPalette(record.palette) ? record.palette : "nature",
        origin: record.origin === "local" ? "local" : "ai",
        title,
        summaryNote: typeof record.summaryNote === "string" ? record.summaryNote.slice(0, 500) : "",
        branches,
      });
    }
    return maps;
  } catch {
    return [];
  }
}

export function saveJournal(items: SavedMap[]): boolean {
  return write(KEYS.journal, JSON.stringify(items));
}

export function loadThemeDark(): boolean {
  return read(KEYS.theme) === "dark";
}

export function saveThemeDark(dark: boolean) {
  write(KEYS.theme, dark ? "dark" : "light");
}

export type Draft = {
  text: string;
  instruction: string;
  image: string | null;
  palette: PaletteId;
};

export function loadDraft(): Draft {
  const image = read(KEYS.draftImage);
  const safeImage =
    image && image.startsWith("data:image/") && image.length < 1_500_000 ? image : null;
  const palette = read(KEYS.palette);
  return {
    text: (read(KEYS.draftText) ?? "").slice(0, 10_000),
    instruction: (read(KEYS.draftInstruction) ?? "").slice(0, 400),
    image: safeImage,
    palette: isPalette(palette) ? palette : "nature",
  };
}

export function saveDraftText(text: string, instruction: string) {
  write(KEYS.draftText, text.slice(0, 10_000));
  write(KEYS.draftInstruction, instruction.slice(0, 400));
}

export function saveDraftImage(dataUrl: string | null) {
  if (!dataUrl) {
    remove(KEYS.draftImage);
    return;
  }
  if (!write(KEYS.draftImage, dataUrl)) remove(KEYS.draftImage);
}

export function saveDraftPalette(palette: PaletteId) {
  write(KEYS.palette, palette);
}

export function clearDraft() {
  remove(KEYS.draftText);
  remove(KEYS.draftInstruction);
  remove(KEYS.draftImage);
}
