import type { Metadata } from "next";
import "./globals.css";
import { Geist } from "next/font/google";
import { THEME_PREHYDRATION_SCRIPT } from "@/lib/theme-preference";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

function resolveMetadataBase(): URL | undefined {
  const explicitUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  const raw =
    explicitUrl || (vercelHost ? `https://${vercelHost}` : undefined);

  if (!raw) return undefined;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
  } catch {
    // Ignore invalid optional metadataBase env values
  }
  return undefined;
}

const metadataBase = resolveMetadataBase();

export const metadata: Metadata = {
  ...(metadataBase ? { metadataBase } : {}),
  title: {
    default: "Note It! — Local-First Sticky-Note Workspace",
    template: "%s — Note It!",
  },
  description:
    "A calm, desktop-inspired sticky-note workspace for capturing, editing, and arranging tasks on a freeform canvas. Saves locally in your browser by default.",
  applicationName: "Note It!",
  icons: {
    icon: [
      {
        url: "/note-it-favicon-adaptive-transparent.svg",
        type: "image/svg+xml",
      },
    ],
    shortcut: "/note-it-favicon-adaptive-transparent.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      data-workspace-theme="dark"
      className={cn("dark font-sans", geist.variable)}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: THEME_PREHYDRATION_SCRIPT }}
        />
      </head>
      <body className="min-h-dvh overflow-x-hidden">{children}</body>
    </html>
  );
}
