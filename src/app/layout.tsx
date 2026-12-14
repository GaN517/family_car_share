import type { Metadata, Viewport } from "next";
import { Geist_Mono, LINE_Seed_JP } from "next/font/google";
import "./globals.css";
import Providers from "@/components/providers";

// LINE と同じ「LINE Seed JP」。丸みのある柔らかい字形で、日本語の文字は表示に必要な分だけ読み込まれます
const lineSeed = LINE_Seed_JP({
  variable: "--font-line-seed",
  weight: ["400", "700", "800"],
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Family Car Share",
  appleWebApp: { capable: true, title: "Car Share", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f6fb",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ja"
      className={`${lineSeed.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
