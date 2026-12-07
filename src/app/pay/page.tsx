"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertCircle,
  Ban,
  Bell,
  Check,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Plus,
  Printer,
  RotateCw,
  Send,
  XCircle,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  downloadInvoicesCsv,
  printInvoiceReceiptPdf,
} from "@/components/pay/invoice-print";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import {
  SUPPORTED_CURRENCIES,
  formatFiat,
  type FiatCurrencyCode,
} from "@/lib/currencies";
import {
  buildInvoiceReminderText,
  formatRecurrenceLabel,
  getInvoiceLifecycle,
  type RecurrenceInterval,
} from "@/lib/invoice-utils";
import type { InvoiceRecord, MultiFiatRates } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

export default function PayPage() {
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const [currencyOverride, setCurrencyOverride] = useState<FiatCurrencyCode | null>(null);
  const invoiceCurrency = currencyOverride ?? currency;

  const [fiatAmount, setFiatAmount] = useState("");
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [dueInDays, setDueInDays] = useState<number>(7);
  const [recurrenceInterval, setRecurrenceInterval] =
    useState<RecurrenceInterval>("none");

  const [rates, setRates] = useState<MultiFiatRates | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [activeInvoice, setActiveInvoice] = useState<InvoiceRecord | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadRatesAndInvoices = useCallback(async () => {
    try {
      const rRes = await fetch("/api/rates", { cache: "no-store" });
      if (rRes.ok) {
        const rJson = (await rRes.json()) as MultiFiatRates;
        setRates(rJson);
      }
    } catch {
      // Handled on submit if missing
    }

    if (!connected || !publicKey) {
      setInvoices([]);
      return;
    }

    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/invoices?wallet=${encodeURIComponent(publicKey.toBase58())}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const json = (await res.json()) as { invoices: InvoiceRecord[] };
        setInvoices(json.invoices);
        setNowMs(Date.now());
        if (!activeInvoice && json.invoices.length > 0) {
          setActiveInvoice(json.invoices[0]);
        }
      }
    } finally {
      setLoadingList(false);
    }
  }, [activeInvoice, connected, publicKey]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadRatesAndInvoices();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadRatesAndInvoices]);

  const parsedAmount = Number(fiatAmount);
  const usdcRate = rates?.usdcFiat[invoiceCurrency] ?? null;
  const estimatedUsdc =
    usdcRate && Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount / usdcRate
      : null;

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || !publicKey) {
      setError("Connect your Solana Mainnet wallet first to receive USDC settlements.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          creatorWallet: publicKey.toBase58(),
          title: title.trim(),
          clientName: clientName.trim() || null,
          fiatCurrency: invoiceCurrency,
          fiatAmount: parsedAmount,
          dueInDays,
          recurrenceInterval,
        }),
      });
      const json = (await res.json()) as { invoice?: InvoiceRecord; error?: string };
      if (!res.ok || !json.invoice) {
        throw new Error(json.error || "Could not create invoice.");
      }
      setNowMs(Date.now());
      setActiveInvoice(json.invoice);
      setInvoices((prev) => [json.invoice!, ...prev]);
      setFiatAmount("");
      setTitle("");
      setClientName("");
      setRecurrenceInterval("none");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create invoice.");
    } finally {
      setSubmitting(false);
    }
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "";

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    if (!connected || !publicKey) return;
    setCancellingId(invoiceId);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          creatorWallet: publicKey.toBase58(),
          action: "cancel",
        }),
      });
      const json = (await res.json()) as { invoice?: InvoiceRecord; error?: string };
      if (!res.ok || !json.invoice) {
        throw new Error(json.error || "Could not cancel invoice.");
      }
      setInvoices((prev) => prev.map((row) => (row.id === invoiceId ? json.invoice! : row)));
      setActiveInvoice((prev) => (prev?.id === invoiceId ? json.invoice! : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel invoice.");
    } finally {
      setCancellingId(null);
    }
  };

  const handleSendReminder = async (inv: InvoiceRecord) => {
    if (!connected || !publicKey) return;
    setRemindingId(inv.id);
    setError(null);
    try {
      const lifecycle = getInvoiceLifecycle(inv, nowMs);
      const reminderText = buildInvoiceReminderText({
        title: inv.title,
        clientName: inv.clientName,
        formattedAmount: formatFiat(inv.fiatAmount, inv.fiatCurrency),
        usdcAmount: inv.usdcAmount,
        checkoutUrl: `${origin}/pay/${inv.id}`,
        dueLabel: lifecycle.dueLabel,
        isOverdue: lifecycle.isOverdue,
      });

      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator
          .share({
            title: `Invoice Reminder · ${inv.title}`,
            text: reminderText,
          })
          .catch(async () => {
            await navigator.clipboard.writeText(reminderText);
          });
      } else {
        await navigator.clipboard.writeText(reminderText);
      }

      const res = await fetch(`/api/invoices/${encodeURIComponent(inv.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          creatorWallet: publicKey.toBase58(),
          action: "remind",
        }),
      });
      const json = (await res.json()) as { invoice?: InvoiceRecord };
      if (res.ok && json.invoice) {
        setInvoices((prev) => prev.map((row) => (row.id === inv.id ? json.invoice! : row)));
        setActiveInvoice((prev) => (prev?.id === inv.id ? json.invoice! : prev));
      }
      setCopiedKey(`remind-${inv.id}`);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare reminder.");
    } finally {
      setRemindingId(null);
    }
  };

  const handlePrefillRecurring = (inv: InvoiceRecord) => {
    setCurrencyOverride(inv.fiatCurrency);
    setFiatAmount(String(inv.fiatAmount));
    setTitle(inv.title);
    setClientName(inv.clientName || "");
    const nextSched: RecurrenceInterval =
      inv.recurrenceInterval === "weekly" ||
      inv.recurrenceInterval === "biweekly" ||
      inv.recurrenceInterval === "monthly"
        ? inv.recurrenceInterval
        : "none";
    setRecurrenceInterval(nextSched);
    if (nextSched === "weekly") setDueInDays(7);
    else if (nextSched === "biweekly") setDueInDays(14);
    else if (nextSched === "monthly") setDueInDays(30);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <AppShell
      title="Get Paid"
      subtitle="Bill clients in your local currency. They pay with any liquid Solana token and you receive USDC."
    >
      <div className="space-y-5">
        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-12">
          {/* Create Invoice Form */}
          <form onSubmit={handleCreateInvoice} className="sapa-card space-y-4 p-6 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="sapa-pill">
                <Send className="h-3.5 w-3.5 text-[#1B4332]" />
                New Invoice
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F1E9] px-3 py-1 text-xs font-semibold text-[#1B4332]">
                <Zap className="h-3.5 w-3.5" />
                Pay With Any Token
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="text-[11px] font-semibold text-[#655F56]">Currency</label>
                <div className="relative mt-1">
                  <select
                    value={invoiceCurrency}
                    onChange={(e) => setCurrencyOverride(e.target.value as FiatCurrencyCode)}
                    className="sapa-select w-full cursor-pointer appearance-none pl-3.5 pr-10 py-2.5 text-sm font-bold"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#655F56]" />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-[#655F56]">Amount</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={fiatAmount}
                  onChange={(e) => setFiatAmount(e.target.value)}
                  placeholder="e.g. 250000"
                  className="sapa-input font-mono-num mt-1 w-full px-4 py-2.5 text-sm font-bold"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#655F56]">
                What is this for?
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Landing Page Design Sprint"
                className="sapa-input mt-1 w-full px-4 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#655F56]">
                Client name (optional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Acme Studio"
                className="sapa-input mt-1 w-full px-4 py-2.5 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[#655F56]">Due In</label>
                <div className="relative mt-1">
                  <select
                    value={dueInDays}
                    onChange={(e) => setDueInDays(Number(e.target.value))}
                    className="sapa-select w-full cursor-pointer appearance-none pl-3.5 pr-9 py-2 text-xs font-bold"
                  >
                    <option value={0}>No expiry</option>
                    <option value={3}>3 days</option>
                    <option value={7}>7 days</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#655F56]" />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#655F56]">Schedule</label>
                <div className="relative mt-1">
                  <select
                    value={recurrenceInterval}
                    onChange={(e) => setRecurrenceInterval(e.target.value as RecurrenceInterval)}
                    className="sapa-select w-full cursor-pointer appearance-none pl-3.5 pr-9 py-2 text-xs font-bold"
                  >
                    <option value="none">One-time</option>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Bi-weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#655F56]" />
                </div>
              </div>
            </div>

            {estimatedUsdc !== null && (
              <div className="flex items-center justify-between rounded-2xl bg-[#EAE2D3]/70 px-4 py-3 text-xs">
                <span className="font-medium text-[#655F56]">Live CoinGecko USDC quote</span>
                <span className="font-mono-num font-bold text-[#1B4332]">
                  ≈ {estimatedUsdc.toFixed(2)} USDC
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !connected}
              className="sapa-btn-primary w-full px-5 py-3 text-sm disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {!connected
                ? "Connect Wallet Above to Create Invoice"
                : submitting
                ? "Creating Invoice..."
                : "Create Payment Link & Blink"}
            </button>
          </form>

          {/* Shareable Invoice + Invoice History */}
          <div className="space-y-5 lg:col-span-7">
            {activeInvoice ? (
              (() => {
                const activeLifecycle = getInvoiceLifecycle(activeInvoice, nowMs);
                const activeSchedule = formatRecurrenceLabel(activeInvoice.recurrenceInterval);
                return (
                  <section className="sapa-card space-y-4 p-6">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#655F56]">
                          Shareable Checkout
                        </p>
                        <h2 className="font-display truncate text-xl font-bold text-[#181613]">
                          {activeInvoice.title}
                        </h2>
                        {(activeLifecycle.dueLabel || activeSchedule) && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#655F56]">
                            {activeLifecycle.dueLabel && (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5",
                                  activeLifecycle.isOverdue
                                    ? "bg-[#F7E2E0] text-[#A62626]"
                                    : "bg-[#EAE2D3] text-[#181613]"
                                )}
                              >
                                {activeLifecycle.dueLabel}
                              </span>
                            )}
                            {activeSchedule && (
                              <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[#156141]">
                                {activeSchedule}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-3 py-1 text-xs font-bold",
                          activeLifecycle.displayStatus === "PAID"
                            ? "bg-[#E3F1E9] text-[#156141]"
                            : activeLifecycle.displayStatus === "CANCELLED" ||
                              activeLifecycle.displayStatus === "OVERDUE"
                            ? "bg-[#F7E2E0] text-[#A62626]"
                            : "bg-[#F8ECD6] text-[#9A5B13]"
                        )}
                      >
                        {activeLifecycle.displayStatus}
                      </span>
                    </div>

                    {activeInvoice.status === "CANCELLED" ? (
                      <div className="flex items-start gap-3 rounded-3xl border border-[#A62626]/25 bg-[#F7E2E0]/70 p-5 text-xs text-[#A62626]">
                        <Ban className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-bold">Invoice Cancelled</p>
                          <p className="mt-1 leading-relaxed text-[#181613]">
                            This invoice ({formatFiat(activeInvoice.fiatAmount, activeInvoice.fiatCurrency)} ·{" "}
                            {activeInvoice.usdcAmount.toFixed(2)} USDC) has been cancelled. Its payment
                            link and Solana Blink no longer accept payments.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col items-center gap-4 rounded-3xl border border-[#E5DEC9] bg-[#F4EFE6] p-5 sm:flex-row sm:items-center sm:justify-between">
                          <div className="rounded-2xl bg-[#FBF9F4] p-3 shadow-sm">
                            <QRCodeSVG
                              value={`${origin}/pay/${activeInvoice.id}`}
                              size={148}
                              bgColor="#FBF9F4"
                              fgColor="#181613"
                            />
                          </div>
                          <div className="flex-1 text-center sm:text-left">
                            <p className="text-xs font-semibold uppercase tracking-wide text-[#655F56]">
                              Invoice Amount
                            </p>
                            <p className="font-display font-mono-num mt-1 text-3xl font-extrabold text-[#181613]">
                              {formatFiat(activeInvoice.fiatAmount, activeInvoice.fiatCurrency)}
                            </p>
                            <p className="font-mono-num mt-1 text-xs font-semibold text-[#1B4332]">
                              Settles as {activeInvoice.usdcAmount.toFixed(2)} USDC to{" "}
                              {shortenAddress(activeInvoice.creatorWallet, 4)}
                            </p>

                            <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
                              {activeInvoice.status === "PENDING" && (
                                <>
                                  <button
                                    type="button"
                                    disabled={remindingId === activeInvoice.id}
                                    onClick={() => void handleSendReminder(activeInvoice)}
                                    className="sapa-btn-secondary min-h-[36px] px-3.5 py-1.5 text-xs disabled:opacity-50"
                                  >
                                    {copiedKey === `remind-${activeInvoice.id}` ? (
                                      <Check className="h-3.5 w-3.5 text-[#156141]" />
                                    ) : (
                                      <Bell className="h-3.5 w-3.5 text-[#1B4332]" />
                                    )}
                                    {copiedKey === `remind-${activeInvoice.id}`
                                      ? "Reminded"
                                      : "Remind Client"}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={cancellingId === activeInvoice.id}
                                    onClick={() => void handleCancelInvoice(activeInvoice.id)}
                                    className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#A62626]/35 bg-[#F7E2E0] px-3.5 py-1.5 text-xs font-bold text-[#A62626] transition hover:bg-[#A62626] hover:text-[#FBF9F4] disabled:opacity-50"
                                  >
                                    {cancellingId === activeInvoice.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <XCircle className="h-3.5 w-3.5" />
                                    )}
                                    {cancellingId === activeInvoice.id
                                      ? "Cancelling..."
                                      : "Cancel"}
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  printInvoiceReceiptPdf(
                                    activeInvoice,
                                    formatFiat(activeInvoice.fiatAmount, activeInvoice.fiatCurrency),
                                    `${origin}/pay/${activeInvoice.id}`
                                  )
                                }
                                className="sapa-btn-secondary min-h-[36px] px-3.5 py-1.5 text-xs"
                              >
                                <Printer className="h-3.5 w-3.5 text-[#1B4332]" />
                                Print / PDF
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => copyText("link", `${origin}/pay/${activeInvoice.id}`)}
                            className="sapa-btn-secondary px-4 py-2.5 text-xs"
                          >
                            {copiedKey === "link" ? (
                              <Check className="h-4 w-4 text-[#156141]" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                            {copiedKey === "link" ? "Checkout Link Copied" : "Copy Checkout Link"}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                "blink",
                                `${origin}/blink?action=solana-action:${encodeURIComponent(
                                  `${origin}/api/actions/pay/${activeInvoice.id}`
                                )}`
                              )
                            }
                            className="sapa-btn-accent px-4 py-2.5 text-xs"
                          >
                            {copiedKey === "blink" ? (
                              <Check className="h-4 w-4 text-[#156141]" />
                            ) : (
                              <Zap className="h-4 w-4" />
                            )}
                            {copiedKey === "blink" ? "Blink URL Copied" : "Copy Solana Blink"}
                          </button>
                        </div>
                      </>
                    )}
                  </section>
                );
              })()
            ) : (
              <section className="sapa-card-soft p-6 text-sm text-[#655F56]">
                Create an invoice on the left to generate its Solana Pay QR code, mobile
                checkout page, and shareable Solana Blink.
              </section>
            )}

            {connected && (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#181613]">Your Invoices</h2>
                  {invoices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => downloadInvoicesCsv(invoices)}
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <Download className="h-3.5 w-3.5 text-[#1B4332]" />
                      Export CSV
                    </button>
                  )}
                </div>
                {loadingList ? (
                  <div className="sapa-card-soft h-20 animate-pulse" />
                ) : invoices.length === 0 ? (
                  <div className="sapa-card-soft p-5 text-center text-xs text-[#655F56]">
                    No invoices created from this wallet yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {invoices.map((inv) => {
                      const selected = activeInvoice?.id === inv.id;
                      const lifecycle = getInvoiceLifecycle(inv, nowMs);
                      const schedule = formatRecurrenceLabel(inv.recurrenceInterval);
                      return (
                        <div
                          key={inv.id}
                          className={cn(
                            "sapa-card-soft flex items-center justify-between gap-3 p-4 transition hover:border-[#1B4332]/35",
                            selected && "border-[#1B4332]/50 bg-[#E3F1E9]/30"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveInvoice(inv);
                              if (typeof window !== "undefined") {
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }
                            }}
                            className="min-w-0 flex-1 cursor-pointer text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-bold text-[#181613]">
                                {inv.title}
                              </p>
                              {schedule && (
                                <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[10px] font-bold text-[#156141]">
                                  {schedule}
                                </span>
                              )}
                            </div>
                            <p className="font-mono-num text-xs text-[#655F56]">
                              {formatFiat(inv.fiatAmount, inv.fiatCurrency)} ·{" "}
                              {inv.usdcAmount.toFixed(2)} USDC
                              {lifecycle.dueLabel ? ` · ${lifecycle.dueLabel}` : ""}
                            </p>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-1 text-[11px] font-bold",
                                lifecycle.displayStatus === "PAID"
                                  ? "bg-[#E3F1E9] text-[#156141]"
                                  : lifecycle.displayStatus === "CANCELLED" ||
                                    lifecycle.displayStatus === "OVERDUE"
                                  ? "bg-[#F7E2E0] text-[#A62626]"
                                  : "bg-[#F8ECD6] text-[#9A5B13]"
                              )}
                            >
                              {lifecycle.displayStatus}
                            </span>

                            <button
                              type="button"
                              onClick={() => handlePrefillRecurring(inv)}
                              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#EAE2D3] text-[#181613] transition hover:bg-[#E5DEC9]"
                              aria-label={`Repeat invoice ${inv.title}`}
                              title="Re-issue / repeat invoice"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>

                            {inv.status === "PENDING" && (
                              <>
                                <button
                                  type="button"
                                  disabled={remindingId === inv.id}
                                  onClick={() => void handleSendReminder(inv)}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#EAE2D3] text-[#1B4332] transition hover:bg-[#E5DEC9] disabled:opacity-50"
                                  aria-label={`Send reminder for ${inv.title}`}
                                  title="Remind client"
                                >
                                  {copiedKey === `remind-${inv.id}` ? (
                                    <Check className="h-3.5 w-3.5 text-[#156141]" />
                                  ) : (
                                    <Bell className="h-3.5 w-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyText(`row-${inv.id}`, `${origin}/pay/${inv.id}`)
                                  }
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#EAE2D3] text-[#181613] transition hover:bg-[#E5DEC9]"
                                  aria-label={`Copy link for ${inv.title}`}
                                  title="Copy checkout link"
                                >
                                  {copiedKey === `row-${inv.id}` ? (
                                    <Check className="h-3.5 w-3.5 text-[#156141]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={cancellingId === inv.id}
                                  onClick={() => void handleCancelInvoice(inv.id)}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F7E2E0] text-[#A62626] transition hover:bg-[#A62626] hover:text-[#FBF9F4] disabled:opacity-50"
                                  aria-label={`Cancel invoice ${inv.title}`}
                                  title="Cancel invoice"
                                >
                                  {cancellingId === inv.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
