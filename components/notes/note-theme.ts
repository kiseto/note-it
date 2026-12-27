import type { NoteColor, NotePriority, NoteStatus } from "@/lib/contracts/notes";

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
}

export const NOTE_STATUS_META: Record<NoteStatus, NoteStatusMeta> = {
  todo: {
    id: "todo",
    label: "To do",
    shortLabel: "To do",
  },
  in_progress: {
    id: "in_progress",
    label: "In progress",
    shortLabel: "Doing",
  },
  done: {
    id: "done",
    label: "Done",
    shortLabel: "Done",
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

export interface NotePriorityMeta {
  id: NotePriority;
  label: string;
  shortLabel: string;
  /** Accessible badge styling classes on pastel note surfaces. */
  cardChipClassName: string;
  /** Whether the chip uses primary note ink or muted note ink (both >= 4.5:1). */
  tone: "ink" | "muted";
}

export const NOTE_PRIORITY_DISPLAY_ORDER: readonly NotePriority[] = [
  "high",
  "medium",
  "low",
] as const;

export const NOTE_PRIORITY_META: Record<NotePriority, NotePriorityMeta> = {
  low: {
    id: "low",
    label: "Low",
    shortLabel: "Low",
    cardChipClassName: "border-black/15 bg-transparent font-medium",
    tone: "muted",
  },
  medium: {
    id: "medium",
    label: "Medium",
    shortLabel: "Medium",
    cardChipClassName: "border-black/18 bg-black/[0.06] font-medium",
    tone: "ink",
  },
  high: {
    id: "high",
    label: "High",
    shortLabel: "High",
    cardChipClassName: "border-black/26 bg-black/[0.11] font-semibold",
    tone: "ink",
  },
};
