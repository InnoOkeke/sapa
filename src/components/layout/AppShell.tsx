"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReceiptText, Send, ShieldCheck, Wallet } from "lucide-react";
import { CoinGeckoBadge, SapaWordmark } from "@/components/icons/sapa-icons";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { SUPPORTED_CURRENCIES, type FiatCurrencyCode } from "@/lib/currencies";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/pocket", label: "Pocket", icon: Wallet },
  { href: "/pay", label: "Get Paid", icon: Send },
  { href: "/guard", label: "Guard", icon: ShieldCheck },
  { href: "/tax", label: "Tax", icon: ReceiptText },
] as const;

function DesktopNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Desktop navigation"
      className="hidden items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1 shadow-[0_1px_4px_rgba(24,22,19,0.04)] md:flex"
    >
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
              active
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:bg-[#EAE2D3]/60 hover:text-[#181613]"
            )}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-3 z-40 mx-auto max-w-md px-4 md:hidden"
    >
      <div className="grid grid-cols-4 gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]/95 p-1.5 shadow-[0_10px_30px_rgba(24,22,19,0.1)] backdrop-blur-md">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[11px] font-semibold transition",
                active
                  ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                  : "text-[#655F56] hover:bg-[#EAE2D3]/60 hover:text-[#181613]"
              )}
            >
              <Icon className="h-4 w-4" strokeWidth={2.2} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Responsive Warm Beige application shell with desktop top nav, mobile bottom dock,
 * local currency switcher, and Mainnet wallet connect button.
 */
export function AppShell({
  title,
  subtitle,
  maxWidth = "default",
  children,
}: {
  title?: string;
  subtitle?: string;
  maxWidth?: "default" | "narrow";
  children: React.ReactNode;
}) {
  const { currency, setCurrency } = useCurrency();

  return (
    <div className="min-h-screen bg-[#F4EFE6] text-[#181613] pb-28 md:pb-14">
      <header className="sticky top-0 z-30 border-b border-[#E5DEC9] bg-[#F4EFE6]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/" aria-label="SAPA Home" className="shrink-0">
            <SapaWordmark />
          </Link>

          <Suspense fallback={null}>
            <DesktopNav />
          </Suspense>

          <div className="flex items-center gap-2">
            <label htmlFor="sapa-currency-select" className="sr-only">
              Local currency
            </label>
            <select
              id="sapa-currency-select"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as FiatCurrencyCode)}
              className="h-[40px] cursor-pointer rounded-full border border-[#DDD4C0] bg-[#FBF9F4] px-3 text-xs font-semibold text-[#181613] outline-none transition hover:border-[#1B4332]/45 focus:border-[#1B4332]"
            >
              {SUPPORTED_CURRENCIES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code} ({item.symbol})
                </option>
              ))}
            </select>

            <WalletConnectButton />
          </div>
        </div>
      </header>

      <main
        className={cn(
          "mx-auto w-full px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8",
          maxWidth === "narrow" ? "max-w-xl" : "max-w-6xl"
        )}
      >
        {(title || subtitle) && (
          <div className="mb-6">
            {title && (
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#181613] sm:text-3xl">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#655F56] sm:text-base">
                {subtitle}
              </p>
            )}
          </div>
        )}

        {children}

        <footer className="mt-12 flex justify-center border-t border-[#E5DEC9]/70 pt-6">
          <CoinGeckoBadge />
        </footer>
      </main>

      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  );
}
