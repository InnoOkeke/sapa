import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SAPA — Plain-English Solana Money",
    short_name: "SAPA",
    description:
      "Solana Pocket, Tokenized Stocks, Shield Safety & Instant Local-Fiat Invoices.",
    start_url: "/pocket",
    display: "standalone",
    background_color: "#F4EFE6",
    theme_color: "#1B4332",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/brand/sapa-icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
