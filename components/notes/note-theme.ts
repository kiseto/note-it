import type { NoteColor, NoteStatus } from "@/lib/contracts/notes";

export interface NoteColorTheme {
  id: NoteColor;
  label: string;
  swatch: string;
  bgVar: string;
  headerVar: string;
  borderVar: string;
  inkVar: string;
  mutedVar: string;
}

export const NOTE_COLOR_THEMES: Record<NoteColor, NoteColorTheme> = {
  yellow: {
    id: "yellow",
    label: "Yellow",
    swatch: "#F5E48E",
    bgVar: "var(--note-yellow-bg)",
    headerVar: "var(--note-yellow-header)",
    borderVar: "var(--note-yellow-border)",
    inkVar: "var(--note-yellow-ink)",
    mutedVar: "var(--note-yellow-muted)",
  },
  peach: {
    id: "peach",
    label: "Peach",
    swatch: "#F4C2A5",
    bgVar: "var(--note-peach-bg)",
    headerVar: "var(--note-peach-header)",
    borderVar: "var(--note-peach-border)",
    inkVar: "var(--note-peach-ink)",
    mutedVar: "var(--note-peach-muted)",
  },
  sage: {
    id: "sage",
    label: "Sage",
    swatch: "#BDE0C1",
    bgVar: "var(--note-sage-bg)",
    headerVar: "var(--note-sage-header)",
    borderVar: "var(--note-sage-border)",
    inkVar: "var(--note-sage-ink)",
    mutedVar: "var(--note-sage-muted)",
  },
  lavender: {
    id: "lavender",
    label: "Lavender",
    swatch: "#CFC2F2",
    bgVar: "var(--note-lavender-bg)",
    headerVar: "var(--note-lavender-header)",
    borderVar: "var(--note-lavender-border)",
    inkVar: "var(--note-lavender-ink)",
    mutedVar: "var(--note-lavender-muted)",
  },
};

export interface NoteStatusMeta {
  id: NoteStatus;
  label: string;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
}

export const NOTE_STATUS_META: Record<NoteStatus, NoteStatusMeta> = {
  todo: {
    id: "todo",
    label: "To do",
    shortLabel: "To do",
    dotClass: "bg-stone-700",
    badgeClass: "bg-black/8 text-black/80 border-black/12",
  },
  in_progress: {
    id: "in_progress",
    label: "In progress",
    shortLabel: "Doing",
    dotClass: "bg-amber-800",
    badgeClass: "bg-amber-950/12 text-amber-950 border-amber-950/20",
  },
  done: {
    id: "done",
    label: "Done",
    shortLabel: "Done",
    dotClass: "bg-emerald-800",
    badgeClass: "bg-emerald-950/12 text-emerald-950 border-emerald-950/20",
  },
};

export function nextNoteStatus(current: NoteStatus): NoteStatus {
  switch (current) {
    case "todo":
      return "in_progress";
    case "in_progress":
      return "done";
    case "done":
      return "todo";
  }
}
