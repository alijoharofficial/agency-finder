import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const hasLogo = fs.existsSync(path.join(process.cwd(), "public", "tech24-logo.svg"));

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_HAS_LOGO: hasLogo ? "1" : "" },
  // Server-only heavy deps stay as Node externals (not bundled).
  serverExternalPackages: ["exceljs", "cheerio"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  // Agency Finder moved under /agencies when the app became Resource Pitcher (now Finder.io); old links keep working.
  async redirects() {
    return [
      { source: "/search/new", destination: "/agencies/new", permanent: true },
      { source: "/search/:id", destination: "/agencies/:id", permanent: true },
      { source: "/history", destination: "/agencies/history", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
