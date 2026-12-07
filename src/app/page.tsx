import Link from "next/link";
import {
  ArrowRight,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import { CoinGeckoBadge, SapaMarkIcon, SapaWordmark } from "@/components/icons/sapa-icons";

const FEATURES = [
  {
    href: "/pocket",
    badge: "Pocket & News",
    title: "Your Solana money in plain English",
    description:
      "Connect your Mainnet wallet to see crypto, stocks, and commodities priced in your local currency — plus your weekly PnL note and live CoinGecko news.",
    icon: Wallet,
    tone: "bg-[#E3F1E9] text-[#1B4332]",
  },
  {
    href: "/markets",
    badge: "Live Markets",
    title: "Tokens, US stocks, ETFs & commodities",
    description:
      "Track trending Solana pools across 24h/6h/1h/5m, save favorites to your Watchlist, and buy or sell verified US stocks and tokenized gold directly.",
    icon: TrendingUp,
    tone: "bg-[#EAE2D3] text-[#181613]",
  },
  {
    href: "/guard",
    badge: "SAPA Swap",
    title: "Shield-checked swaps for new SPL tokens",
    description:
      "Before aping into newly listed Solana tokens, run SAPA Shield (mint/freeze risk, top holders, pool depth, trade flow) to unlock SAPA Swap.",
    icon: ShieldCheck,
    tone: "bg-[#E3F1E9] text-[#1B4332]",
  },
  {
    href: "/pay",
    badge: "Get Paid",
    title: "Local-fiat invoices & Solana Blinks",
    description:
      "Bill clients in NGN, EUR, GBP, or USD. They pay with any liquid Solana token via QR or Blink, and you settle cleanly in USDC.",
    icon: Send,
    tone: "bg-[#F4C95D]/40 text-[#181613]",
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Bill in local fiat",
    detail: "Share a QR link or Solana Blink priced in NGN, EUR, GBP, or USD.",
    icon: Send,
  },
  {
    step: "02",
    title: "Track live markets & news",
    detail: "Follow trending Solana tokens, market headlines, and your Watchlist.",
    icon: TrendingUp,
  },
  {
    step: "03",
    title: "Buy US stocks & gold directly",
    detail: "Swap into CoinGecko-verified equities, ETFs, and commodities cleanly.",
    icon: Sparkles,
  },
  {
    step: "04",
    title: "Verify new tokens first",
    detail: "Plain-English CoinGecko checks gate SAPA Swap for newly listed SPL mints.",
    icon: ShieldCheck,
  },
] as const;

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F4EFE6] text-[#181613]">
      <header className="sticky top-0 z-30 border-b border-[#E5DEC9]/70 bg-[#F4EFE6]/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
          <Link href="/" aria-label="SAPA Home">
            <SapaWordmark />
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-[#655F56] md:flex">
            <Link href="/pocket" className="transition hover:text-[#181613]">
              Pocket
            </Link>
            <Link href="/markets" className="transition hover:text-[#181613]">
              Markets
            </Link>
            <Link href="/guard" className="transition hover:text-[#181613]">
              SAPA Swap
            </Link>
            <Link href="/pay" className="transition hover:text-[#181613]">
              Get Paid
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/pay"
              className="sapa-btn-secondary hidden px-4 py-2 text-xs sm:inline-flex"
            >
              Create Invoice
            </Link>
            <Link href="/pocket" className="sapa-btn-primary px-4 py-2 text-xs sm:px-5 sm:text-sm">
              Open Pocket
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:px-8">
        {/* Responsive Hero */}
        <section className="sapa-card relative overflow-hidden p-6 sm:p-10 lg:p-12">
          <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="sapa-pill">
                  <Zap className="h-3.5 w-3.5 text-[#1B4332]" />
                  Solana Mainnet + Blinks
                </span>
                <span className="sapa-pill">Local Fiat First</span>
                <span className="sapa-pill">Zero Jargon</span>
              </div>

              <h1 className="font-display mt-6 text-4xl font-extrabold leading-[1.05] tracking-tight text-[#181613] sm:text-5xl lg:text-6xl">
                Get paid in any token.
                <span className="block text-[#1B4332]">Save in real stocks.</span>
                <span className="block text-[#655F56]">Beat Sapa.</span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#655F56] sm:text-lg">
                SAPA is the everyday Solana money companion for global freelancers — bill
                clients in your local currency, buy US stocks and gold directly, and run
                Shield checks before swapping new SPL tokens.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  href="/pocket"
                  className="sapa-btn-primary px-6 py-3.5 text-sm sm:text-base"
                >
                  Open SAPA Pocket
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/pay"
                  className="sapa-btn-secondary px-6 py-3.5 text-sm sm:text-base"
                >
                  Create Fiat Invoice
                </Link>
                <Link
                  href="/markets"
                  className="sapa-btn-accent px-5 py-3.5 text-sm"
                >
                  <Sparkles className="h-4 w-4" />
                  Explore Markets
                </Link>
              </div>
            </div>

            {/* Right 4-Step Freelancer Loop Card (Zero Fake Data) */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-[#E5DEC9] bg-[#F4EFE6] p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wider text-[#1B4332]">
                  The Everyday Freelancer Loop
                </p>
                <div className="mt-4 space-y-3">
                  {WORKFLOW_STEPS.map(({ step, title, detail, icon: Icon }) => (
                    <div
                      key={step}
                      className="flex items-start gap-3 rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5"
                    >
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E3F1E9] text-[#1B4332]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-[#181613]">
                          <span className="font-mono-num mr-1.5 text-xs text-[#655F56]">
                            {step}
                          </span>
                          {title}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#655F56]">
                          {detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4 Core Flows */}
        <section className="mt-8 grid gap-4 sm:mt-10 md:grid-cols-2">
          {FEATURES.map(({ href, badge, title, description, icon: Icon, tone }) => (
            <Link
              key={href}
              href={href}
              className="sapa-card group flex flex-col justify-between p-6 transition hover:-translate-y-0.5 hover:border-[#1B4332]/40 sm:p-7"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl ${tone}`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={2.2} />
                  </span>
                  <span className="rounded-full bg-[#EAE2D3] px-3 py-1 text-xs font-semibold text-[#181613]">
                    {badge}
                  </span>
                </div>

                <h2 className="font-display mt-5 text-xl font-bold tracking-tight text-[#181613]">
                  {title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#655F56]">{description}</p>
              </div>

              <div className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B4332]">
                <span>Open {badge}</span>
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </section>

        {/* Live Data Guarantee Strip */}
        <section className="sapa-card-soft mt-8 flex flex-col items-start justify-between gap-4 p-6 sm:mt-10 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <SapaMarkIcon className="h-12 w-12 shrink-0" />
            <div>
              <p className="font-display text-base font-bold text-[#181613]">
                100% live Solana Mainnet &amp; CoinGecko data
              </p>
              <p className="text-sm text-[#655F56]">
                No dummy balances, no hardcoded prices — every number comes straight from
                onchain state and CoinGecko&apos;s Analyst endpoints.
              </p>
            </div>
          </div>

          <Link
            href="/guard"
            className="sapa-btn-secondary w-full shrink-0 px-5 py-2.5 text-xs sm:w-auto"
          >
            <TrendingUp className="h-4 w-4 text-[#1B4332]" />
            Check a Token
          </Link>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 border-t border-[#E5DEC9] px-4 py-8 sm:flex-row sm:px-6 lg:px-8">
        <SapaWordmark />
        <CoinGeckoBadge />
      </footer>
    </div>
  );
}
