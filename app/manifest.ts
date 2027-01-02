import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Finder.io by TECH24",
    short_name: "Finder.io",
    description: "Find the right people to contact.",
    start_url: "/",
    display: "standalone",
    background_color: "#050c1b",
    theme_color: "#0b1b3a",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
