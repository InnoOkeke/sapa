import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { CurrencyProvider } from "@/components/providers/CurrencyProvider";
import { SolanaWalletProvider } from "@/components/providers/SolanaWalletProvider";
import "./globals.css";

const bricolage = localFont({
  src: "./fonts/BricolageGrotesque.woff2",
  variable: "--font-bricolage",
  weight: "200 800",
  display: "swap",
});

const jakarta = localFont({
  src: "./fonts/PlusJakartaSans.woff2",
  variable: "--font-jakarta",
  weight: "200 800",
  display: "swap",
});

const jetbrains = localFont({
  src: "./fonts/JetBrainsMono.woff2",
  variable: "--font-jetbrains",
  weight: "100 800",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#1B4332",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const rawMetadataUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "";
const metadataOrigin =
  rawMetadataUrl && !/localhost|127\.0\.0\.1/i.test(rawMetadataUrl)
    ? rawMetadataUrl
    : "https://sapa.inno-okeke.workers.dev";

export const metadata: Metadata = {
  metadataBase: new URL(metadataOrigin),
  title: "SAPA — Plain-English Solana Money for Global Freelancers",
  description:
    "Get paid in any token, verify any Solana coin before you swap, save in live tokenized stocks, and export timestamped tax receipts — in your local currency.",
  appleWebApp: {
    capable: true,
    title: "SAPA",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "SAPA — Plain-English Solana Money for Global Freelancers",
    description:
      "Warm, jargon-free Solana consumer money powered by live CoinGecko market data.",
    images: ["/brand/sapa-icon-512.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable} antialiased`}
    >
      <body className="min-h-dvh flex flex-col bg-[#F4EFE6] text-[#181613]">
        <SolanaWalletProvider>
          <CurrencyProvider>{children}</CurrencyProvider>
        </SolanaWalletProvider>
      </body>
    </html>
  );
}
