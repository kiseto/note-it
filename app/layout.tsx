import type { Metadata } from "next";
import "./globals.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Note It! — Sticky-Note Workspace",
  description:
    "A calm, tactile sticky-note workspace for capturing, editing, and arranging tasks on a freeform canvas.",
  icons: {
    icon: [{ url: "/note-it-favicon-adaptive-transparent.svg", type: "image/svg+xml" }],
    shortcut: "/note-it-favicon-adaptive-transparent.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("dark font-sans", geist.variable)}>
      <body className="min-h-dvh overflow-x-hidden">{children}</body>
    </html>
  );
}
