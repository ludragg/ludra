import type { Locale } from "@/stores/preferences.svelte";

export const noteIcons = {
  volume: "M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14",
  network: "M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01",
  game: "M6 12h4M8 10v4M15 13h.01M18 11h.01M17.32 5H6.68a4 4 0 0 0-3.98 3.59L2 15a3 3 0 0 0 5.24 2l1.46-1.5h6.6L16.76 17A3 3 0 0 0 22 15l-.7-6.41A4 4 0 0 0 17.32 5z",
  call: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  screen: "M2 4h20v13H2zM8 21h8M12 17v4",
  music: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  video: "M23 7l-7 5 7 5zM1 5h15v14H1z",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  profile: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  bolt: "M13 2L3 14h9l-1 8 10-12h-9z",
  bug: "M9 9h6a1 1 0 0 1 1 1v5a4 4 0 0 1-8 0v-5a1 1 0 0 1 1-1zM9 9V8a3 3 0 0 1 6 0v1M4 9l4 2M20 9l-4 2M4 15h4M20 15h-4M5 21l4-3M19 21l-4-3M12 13v6",
  sparkle:
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
} as const;

export type NoteIcon = keyof typeof noteIcons;

export type Note = {
  title: string;
  text: string;
  brief: string;
  icon: NoteIcon;
};

export type ReleaseNotes = {
  summary: string;
  features: Note[];
  fixes: Note[];
};

export type Release = {
  version: string;
  mandatory: boolean;
  notes: Record<Locale, ReleaseNotes>;
};

let local: Promise<Release[]> | null = null;

export function localReleases(): Promise<Release[]> {
  local ??= import("@/changelog.json").then(({ default: data }) => parseReleases(data)).catch(() => []);
  return local;
}

export function parseReleases(value: unknown): Release[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.version !== "string" || !isRecord(entry.notes)) {
      return [];
    }
    const pt = parseNotes(entry.notes.pt);
    return [
      {
        version: entry.version,
        mandatory: entry.mandatory === true,
        notes: { pt, en: entry.notes.en ? parseNotes(entry.notes.en) : pt },
      },
    ];
  });
}

function parseNotes(value: unknown): ReleaseNotes {
  const notes = isRecord(value) ? value : {};
  return {
    summary: typeof notes.summary === "string" ? notes.summary : "",
    features: parseList(notes.features),
    fixes: parseList(notes.fixes),
  };
}

function parseList(value: unknown): Note[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    if (typeof item === "string") {
      return [{ title: "", text: item, brief: item, icon: "sparkle" as NoteIcon }];
    }
    if (!isRecord(item) || typeof item.title !== "string") {
      return [];
    }
    const text = typeof item.text === "string" ? item.text : "";
    return [
      {
        title: item.title,
        text,
        brief: typeof item.brief === "string" ? item.brief : text,
        icon: typeof item.icon === "string" && item.icon in noteIcons ? (item.icon as NoteIcon) : "sparkle",
      },
    ];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
