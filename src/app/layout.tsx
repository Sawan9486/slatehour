import type { Metadata } from "next";
import { Newsreader, Public_Sans } from "next/font/google";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
  variable: "--font-newsreader",
});

// Only for the "Canceled" stamp: fetched when a page shows one, never up front (130 KB).
const newsreaderItalic = Newsreader({
  subsets: ["latin"],
  display: "swap",
  style: "italic",
  weight: "500",
  preload: false,
  variable: "--font-newsreader-italic",
});

const publicSans = Public_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-public-sans",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3200"),
  title: { default: "Slatehour", template: "%s · Slatehour" },
  description: "An appointment book for small businesses.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en-US"
      className={`${newsreader.variable} ${newsreaderItalic.variable} ${publicSans.variable}`}
    >
      <body className="min-h-dvh bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
