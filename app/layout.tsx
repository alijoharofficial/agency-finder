import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

const DESCRIPTION = "Find the teams that need you, and pitch yourself. Agency Finder and Job Finder by TECH24.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  title: { default: "Resource Pitcher", template: "%s · Resource Pitcher" },
  applicationName: "Resource Pitcher",
  description: DESCRIPTION,
  robots: { index: false, follow: false },
  openGraph: { title: "Resource Pitcher by TECH24", description: DESCRIPTION, siteName: "Resource Pitcher", type: "website" },
  twitter: { card: "summary_large_image", title: "Resource Pitcher by TECH24", description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7fb" },
    { media: "(prefers-color-scheme: dark)", color: "#050c1b" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} h-full`}>
      <body className="min-h-full antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
