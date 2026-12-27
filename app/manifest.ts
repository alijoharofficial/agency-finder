import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Resource Pitcher by TECH24",
    short_name: "Resource Pitcher",
    description: "Find the teams that need you, and pitch yourself.",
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
