import type { MetadataRoute } from "next";

/** Lets phones install the site as an app (Share, Add to Home Screen). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Sarly Adre · Finance",
    short_name: "Finance",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#03040b",
    theme_color: "#03040b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
