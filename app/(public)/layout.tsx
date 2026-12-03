import * as React from "react";
import { FeatureDemoMotionProvider } from "@/components/public/feature-demo-showcase";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { PublicThemeProvider } from "@/components/public/public-theme";

export default function PublicLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <PublicThemeProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[var(--primary)] focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-[var(--primary-foreground)] focus:shadow-lg focus:outline-none"
      >
        Skip to content
      </a>
      <PublicHeader />
      <FeatureDemoMotionProvider>
        {children}
        <PublicFooter />
      </FeatureDemoMotionProvider>
    </PublicThemeProvider>
  );
}
