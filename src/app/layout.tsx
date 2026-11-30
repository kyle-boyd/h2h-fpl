import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "H2H Matchup",
  description: "Head to head matchup viewer for Fantasy Premier League",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
