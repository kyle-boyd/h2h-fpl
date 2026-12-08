import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Inter, Space_Grotesk } from "next/font/google";
import { Suspense } from "react";
import NavPending from "@/components/NavPending";
import PrefetchOnIntent from "@/components/PrefetchOnIntent";
import SiteAnalytics from "@/components/SiteAnalytics";
import "./globals.css";

const body = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin", "latin-ext"], weight: ["500", "600", "700"], variable: "--font-display", display: "swap" });
const score = Barlow_Condensed({ subsets: ["latin", "latin-ext"], weight: ["600", "700", "800"], variable: "--font-score", display: "swap" });

export const metadata: Metadata = {
  title: "H2H Matchup",
  description: "Head to head matchup viewer for Fantasy Premier League",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0f14" },
  ],
};

// Apply the saved theme and team view before first paint, so neither flashes.
const THEME_SCRIPT = `try{var t=localStorage.getItem("fpl-h2h:theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;if(localStorage.getItem("fpl-h2h:teamView")==="pitch")document.documentElement.dataset.teamView="pitch"}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${score.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
        <Suspense fallback={null}><NavPending /></Suspense>
        <PrefetchOnIntent />
        <SiteAnalytics />
      </body>
    </html>
  );
}
