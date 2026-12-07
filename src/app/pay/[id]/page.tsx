"use client";

import Link from "next/link";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  ShieldAlert,
  XCircle,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { USDC_MINT, evaluateSwapBalance } from "@/lib/balance-check";
import {
  pollSignatureStatusOnce,
  signAndSendBase64Transaction,
} from "@/lib/client-solana";
import { formatFiat } from "@/lib/currencies";
import type { InvoiceRecord, WalletHolding, WalletSummaryResponse } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

interface QuoteResult {
  quote: {
    inAmount: string;
    outAmount: string;
    priceImpactPct: string;
    routePlan?: Array<{ swapInfo?: { label?: string } }>;
  };
  liquidity: {
    inputLiquidityUsd: number | null;
    warning: string | null;
    isLowLiquidity: boolean;
  };
}

function InvoiceCheckoutInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { connection } = useConnection();
  const { publicKey, connected, wallet, sendTransaction, signTransaction } = useWallet();

  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null);
  const [holdings, setHoldings] = useState<WalletHolding[]>([]);
  const [selectedMint, setSelectedMint] = useState<string>(USDC_MINT);
  const [quoteData, setQuoteData] = useState<QuoteResult | null>(null);

  const [loadingInvoice, setLoadingInvoice] = useState(true);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [preparingPay, setPreparingPay] = useState(false);
  const [paying, setPaying] = useState(false);
  const [preparedPayTx, setPreparedPayTx] = useState<{
    transactionBase64: string;
    lastValidBlockHeight?: number;
    paidAmountToken: number;
    createdAt: number;
  } | null>(null);
  const [pendingPayState, setPendingPayState] = useState<{
    signature: string;
    paidTokenMint: string;
    paidTokenSymbol: string;
    paidTokenAmount: number;
  } | null>(null);
  const [checkingPendingPay, setCheckingPendingPay] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  useEffect(() => {
    if (!preparedPayTx) return;
    const timer = setTimeout(() => {
      setPreparedPayTx(null);
      setError("Prepared payment expired. Tap Prepare Payment again for a fresh quote.");
    }, 45_000);
    return () => clearTimeout(timer);
  }, [preparedPayTx]);

  const fetchInvoice = useCallback(async () => {
    setLoadingInvoice(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { invoice?: InvoiceRecord; error?: string };
      if (!res.ok || !json.invoice) {
        throw new Error(json.error || "Invoice not found.");
      }
      setInvoice(json.invoice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load invoice.");
    } finally {
      setLoadingInvoice(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchInvoice();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchInvoice]);

  useEffect(() => {
    if (!connected || !publicKey) {
      return;
    }

    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoadingWallet(true);
      try {
        const res = await fetch(
          `/api/wallet/${encodeURIComponent(publicKey.toBase58())}`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as WalletSummaryResponse;
        if (cancelled || !data.holdings) return;
        setHoldings(data.holdings);
        if (data.holdings.length > 0) {
          const hasUsdc = data.holdings.some((h) => h.mint === USDC_MINT);
          setSelectedMint(hasUsdc ? USDC_MINT : data.holdings[0].mint);
        }
      } catch {
        // Ignore silent background failure; UI handles empty holdings
      } finally {
        if (!cancelled) setLoadingWallet(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [connected, publicKey]);

  const activeHoldings = connected && publicKey ? holdings : [];
  const selectedHolding = activeHoldings.find((h) => h.mint === selectedMint) || null;

  useEffect(() => {
    if (!invoice || invoice.status === "PAID" || !selectedHolding) {
      return;
    }

    if (selectedHolding.mint === USDC_MINT) {
      return;
    }

    let cancelled = false;
    const usdcRaw = String(Math.round(invoice.usdcAmount * 1_000_000));

    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoadingQuote(true);
      setQuoteError(null);
      try {
        const res = await fetch("/api/swap/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            inputMint: selectedHolding.mint,
            outputMint: USDC_MINT,
            amountRaw: usdcRaw,
            swapMode: "ExactOut",
            slippageBps: 100,
          }),
        });
        const json = (await res.json()) as QuoteResult & { error?: string };
        if (!res.ok) throw new Error(json.error || "Could not quote token swap.");
        if (!cancelled) setQuoteData(json);
      } catch (err) {
        if (!cancelled) {
          setQuoteData(null);
          setQuoteError(err instanceof Error ? err.message : "Quote unavailable.");
        }
      } finally {
        if (!cancelled) setLoadingQuote(false);
      }
    });

  return () => {
      cancelled = true;
    };
  }, [invoice, selectedHolding]);

  const activeQuoteData =
    selectedHolding && selectedHolding.mint !== USDC_MINT ? quoteData : null;
  const activeQuoteError =
    selectedHolding && selectedHolding.mint !== USDC_MINT ? quoteError : null;

  const requiredTokenAmount =
    selectedHolding?.mint === USDC_MINT
      ? invoice?.usdcAmount ?? 0
      : activeQuoteData && selectedHolding
      ? Number(activeQuoteData.quote.inAmount) / 10 ** selectedHolding.decimals
      : null;

  const requiredRaw =
    selectedHolding?.mint === USDC_MINT
      ? String(Math.round((invoice?.usdcAmount ?? 0) * 1_000_000))
      : activeQuoteData?.quote.inAmount ?? null;

  const balanceCheck = selectedHolding
    ? evaluateSwapBalance({
        inputMint: selectedHolding.mint,
        outputMint: USDC_MINT,
        inputSymbol: selectedHolding.symbol,
        inputDecimals: selectedHolding.decimals,
        amountUi: requiredTokenAmount ?? 0,
        amountRaw: requiredRaw,
        holdings: activeHoldings,
      })
    : null;

  const hasEnoughBalance = Boolean(
    selectedHolding &&
      requiredTokenAmount !== null &&
      !loadingWallet &&
      balanceCheck?.sufficient
  );

  const handlePreparePay = async () => {
    if (!invoice || !publicKey || !selectedHolding || requiredTokenAmount === null) return;
    if (!hasEnoughBalance) {
      setError(
        balanceCheck?.reason ||
          `Insufficient ${selectedHolding.symbol} balance in connected wallet.`
      );
      return;
    }

    setPreparingPay(true);
    setPreparedPayTx(null);
    setError(null);

    try {
      const usdcRaw = String(Math.round(invoice.usdcAmount * 1_000_000));
      let quoteToUse = activeQuoteData;
      let paidAmountToken = requiredTokenAmount;

      if (selectedHolding.mint !== USDC_MINT) {
        const freshQuoteRes = await fetch("/api/swap/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            inputMint: selectedHolding.mint,
            outputMint: USDC_MINT,
            amountRaw: usdcRaw,
            swapMode: "ExactOut",
            slippageBps: 100,
          }),
        });
        const freshQuoteJson = (await freshQuoteRes.json()) as QuoteResult & { error?: string };
        if (!freshQuoteRes.ok || !freshQuoteJson.quote) {
          throw new Error(freshQuoteJson.error || "Could not refresh payment quote.");
        }
        quoteToUse = freshQuoteJson;
        setQuoteData(freshQuoteJson);
        paidAmountToken =
          Number(freshQuoteJson.quote.inAmount) / 10 ** selectedHolding.decimals;

        const freshBal = evaluateSwapBalance({
          inputMint: selectedHolding.mint,
          outputMint: USDC_MINT,
          inputSymbol: selectedHolding.symbol,
          inputDecimals: selectedHolding.decimals,
          amountUi: paidAmountToken,
          amountRaw: freshQuoteJson.quote.inAmount,
          holdings: activeHoldings,
        });
        if (!freshBal.sufficient) {
          throw new Error(freshBal.reason || "Insufficient balance at updated quote.");
        }
      }

      const buildBody =
        selectedHolding.mint === USDC_MINT
          ? {
              mode: "direct_usdc",
              payerWallet: publicKey.toBase58(),
              merchantWallet: invoice.creatorWallet,
              usdcAmountRaw: usdcRaw,
            }
          : {
              mode: "jupiter_swap",
              userPublicKey: publicKey.toBase58(),
              merchantWallet: invoice.creatorWallet,
              quoteResponse: quoteToUse?.quote,
            };

      const buildRes = await fetch("/api/swap/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildBody),
      });
      const buildJson = (await buildRes.json()) as {
        transactionBase64?: string;
        lastValidBlockHeight?: number;
        error?: string;
      };
      if (!buildRes.ok || !buildJson.transactionBase64) {
        throw new Error(buildJson.error || "Failed to build settlement transaction.");
      }

      setPreparedPayTx({
        transactionBase64: buildJson.transactionBase64,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
        paidAmountToken,
        createdAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare payment.");
    } finally {
      setPreparingPay(false);
    }
  };

  const handleApprovePay = async () => {
    if (!invoice || !publicKey || !selectedHolding || !preparedPayTx) return;
    const txPayload = preparedPayTx;
    setPaying(true);
    setError(null);
    setPendingPayState(null);

    try {
      const { signature, confirmed } = await signAndSendBase64Transaction({
        transactionBase64: txPayload.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: txPayload.lastValidBlockHeight,
        walletName: wallet?.adapter.name ?? null,
        walletAddress: publicKey.toBase58(),
      });

      setPreparedPayTx(null);
      if (!confirmed) {
        setPendingPayState({
          signature,
          paidTokenMint: selectedHolding.mint,
          paidTokenSymbol: selectedHolding.symbol,
          paidTokenAmount: Number(txPayload.paidAmountToken.toFixed(6)),
        });
        return;
      }

      const confirmRes = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          signature,
          paidByWallet: publicKey.toBase58(),
          paidTokenMint: selectedHolding.mint,
          paidTokenSymbol: selectedHolding.symbol,
          paidTokenAmount: Number(txPayload.paidAmountToken.toFixed(6)),
        }),
      });
      const confirmJson = (await confirmRes.json()) as {
        invoice?: InvoiceRecord;
        error?: string;
      };
      if (!confirmRes.ok || !confirmJson.invoice) {
        throw new Error(confirmJson.error || "Payment sent, but confirmation failed.");
      }
      setInvoice(confirmJson.invoice);
    } catch (err) {
      setPreparedPayTx(null);
      setError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setPaying(false);
    }
  };

  const handleCheckPendingPay = async () => {
    if (!invoice || !publicKey || !pendingPayState) return;
    setCheckingPendingPay(true);
    setError(null);
    try {
      const status = await pollSignatureStatusOnce(pendingPayState.signature);
      if (status.err) {
        setPendingPayState(null);
        throw new Error(`Onchain execution failed: ${status.err}`);
      }
      if (!status.confirmed) {
        setError("Still awaiting Solana finality. Tap Check Confirmation again in a few seconds.");
        return;
      }
      const confirmRes = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          signature: pendingPayState.signature,
          paidByWallet: publicKey.toBase58(),
          paidTokenMint: pendingPayState.paidTokenMint,
          paidTokenSymbol: pendingPayState.paidTokenSymbol,
          paidTokenAmount: pendingPayState.paidTokenAmount,
        }),
      });
      const confirmJson = (await confirmRes.json()) as {
        invoice?: InvoiceRecord;
        error?: string;
      };
      if (!confirmRes.ok || !confirmJson.invoice) {
        throw new Error(confirmJson.error || "Payment confirmed onchain, but invoice update failed.");
      }
      setPendingPayState(null);
      setInvoice(confirmJson.invoice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check confirmation.");
    } finally {
      setCheckingPendingPay(false);
    }
  };

  const isCreator = Boolean(
    connected && publicKey && invoice && publicKey.toBase58() === invoice.creatorWallet
  );

  const handleCancel = async () => {
    if (!invoice || !publicKey) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}`, {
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
      setInvoice(json.invoice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel invoice.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <AppShell
      title="SAPA Checkout"
      subtitle="Pay with any liquid Solana token. Settles in USDC."
      maxWidth="narrow"
    >
      <div className="space-y-4">
        {loadingInvoice ? (
          <div className="sapa-card h-56 animate-pulse" />
        ) : error && !invoice ? (
          <div className="sapa-card p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-[#A62626]" />
            <p className="mt-2 font-bold text-[#181613]">{error}</p>
          </div>
        ) : invoice ? (
          <>
            <section className="sapa-card p-6">
              <div className="flex items-center justify-between">
                <span className="sapa-pill">
                  To {shortenAddress(invoice.creatorWallet, 5)}
                </span>
                <span
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold",
                    invoice.status === "PAID"
                      ? "bg-[#E3F1E9] text-[#156141]"
                      : invoice.status === "CANCELLED"
                      ? "bg-[#F7E2E0] text-[#A62626]"
                      : "bg-[#F8ECD6] text-[#9A5B13]"
                  )}
                >
                  {invoice.status}
                </span>
              </div>

              <h2 className="font-display mt-4 text-2xl font-extrabold text-[#181613]">
                {invoice.title}
              </h2>
              {invoice.clientName && (
                <p className="mt-0.5 text-xs text-[#655F56]">Billed to {invoice.clientName}</p>
              )}

              <div className="mt-5 rounded-3xl bg-[#EAE2D3]/70 p-4">
                <p className="text-xs font-semibold text-[#655F56]">Invoice total</p>
                <p className="font-display font-mono-num mt-0.5 text-3xl font-extrabold text-[#181613]">
                  {formatFiat(invoice.fiatAmount, invoice.fiatCurrency)}
                </p>
                <p className="font-mono-num mt-1 text-xs font-semibold text-[#1B4332]">
                  Exact settlement: {invoice.usdcAmount.toFixed(2)} USDC on Solana Mainnet
                </p>
              </div>
            </section>

            {invoice.status === "PAID" ? (
              <section className="sapa-card border-[#156141]/30 bg-[#E3F1E9]/60 p-6">
                <div className="flex items-center gap-2 text-[#156141]">
                  <CheckCircle2 className="h-6 w-6" />
                  <h3 className="font-display text-xl font-bold">Invoice Paid</h3>
                </div>
                <p className="mt-2 text-sm text-[#181613]">
                  Settled{" "}
                  <span className="font-mono-num font-bold">
                    {invoice.usdcAmount.toFixed(2)} USDC
                  </span>
                  {invoice.paidTokenSymbol
                    ? ` (paid using ${invoice.paidTokenAmount} ${invoice.paidTokenSymbol})`
                    : ""}
                  .
                </p>
                {invoice.paidTxSignature && (
                  <a
                    href={`https://solscan.io/tx/${invoice.paidTxSignature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sapa-btn-primary mt-4 px-4 py-2.5 text-xs"
                  >
                    View on Solscan
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </section>
            ) : invoice.status === "CANCELLED" ? (
              <section className="sapa-card border-[#A62626]/30 bg-[#F7E2E0]/70 p-6">
                <div className="flex items-center gap-2 text-[#A62626]">
                  <Ban className="h-6 w-6" />
                  <h3 className="font-display text-xl font-bold">Invoice Cancelled</h3>
                </div>
                <p className="mt-2 text-sm text-[#181613]">
                  This invoice was cancelled by its creator and no longer accepts payments.
                </p>
                <Link href="/pay" className="sapa-btn-secondary mt-4 inline-flex px-4 py-2 text-xs">
                  Back to Invoices
                </Link>
              </section>
            ) : isCreator ? (
              <section className="sapa-card space-y-4 p-6">
                <div>
                  <span className="rounded-full bg-[#E3F1E9] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#156141]">
                    Creator View
                  </span>
                  <h3 className="font-display mt-2 text-lg font-bold text-[#181613]">
                    This is your invoice
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                    You are connected with the wallet that created this invoice. Share the link
                    or Solana Blink with your client, or cancel it below.
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(window.location.href);
                      setCopiedKey("link");
                      setTimeout(() => setCopiedKey(null), 1800);
                    }}
                    className="sapa-btn-secondary px-4 py-2.5 text-xs"
                  >
                    {copiedKey === "link" ? (
                      <Check className="h-4 w-4 text-[#156141]" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedKey === "link" ? "Link Copied" : "Copy Checkout Link"}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const origin = window.location.origin;
                      await navigator.clipboard.writeText(
                        `${origin}/blink?action=solana-action:${encodeURIComponent(
                          `${origin}/api/actions/pay/${invoice.id}`
                        )}`
                      );
                      setCopiedKey("blink");
                      setTimeout(() => setCopiedKey(null), 1800);
                    }}
                    className="sapa-btn-accent px-4 py-2.5 text-xs"
                  >
                    {copiedKey === "blink" ? (
                      <Check className="h-4 w-4 text-[#156141]" />
                    ) : (
                      <Zap className="h-4 w-4" />
                    )}
                    {copiedKey === "blink" ? "Blink Copied" : "Copy Solana Blink"}
                  </button>
                </div>

                {error && (
                  <p className="rounded-2xl bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5 border-t border-[#E5DEC9] pt-4">
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => void handleCancel()}
                    className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#A62626]/35 bg-[#F7E2E0] px-4 py-2 text-xs font-bold text-[#A62626] transition hover:bg-[#A62626] hover:text-[#FBF9F4] disabled:opacity-50"
                  >
                    {cancelling ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    {cancelling ? "Cancelling..." : "Cancel Invoice"}
                  </button>
                  <Link href="/pay" className="sapa-btn-secondary min-h-[40px] px-4 py-2 text-xs">
                    Manage Invoices
                  </Link>
                </div>
              </section>
            ) : !connected ? (
              <section className="sapa-card-soft p-6 text-center">
                <p className="font-display text-lg font-bold text-[#181613]">
                  Connect your Solana wallet to pay
                </p>
                <p className="mt-1 text-xs text-[#655F56]">
                  Once connected, SAPA scans your Mainnet balances and lets you pay with
                  USDC, SOL, or any liquid token you hold.
                </p>
              </section>
            ) : (
              <section className="sapa-card space-y-4 p-6">
                <h3 className="font-display text-lg font-bold text-[#181613]">
                  Choose how to pay
                </h3>

                {loadingWallet ? (
                  <div className="h-12 animate-pulse rounded-2xl bg-[#EAE2D3]" />
                ) : activeHoldings.length === 0 ? (
                  <p className="text-xs text-[#655F56]">
                    No non-zero Solana Mainnet balances found in your connected wallet.
                  </p>
                ) : (
                  <div className="relative">
                    <select
                      value={selectedMint}
                      onChange={(e) => {
                        setPreparedPayTx(null);
                        setSelectedMint(e.target.value);
                      }}
                      className="sapa-select w-full cursor-pointer appearance-none pl-4 pr-10 py-3 text-sm font-bold"
                    >
                      {activeHoldings.map((h) => (
                        <option key={h.mint} value={h.mint}>
                          {h.symbol} — Balance:{" "}
                          {h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#655F56]" />
                  </div>
                )}

                {loadingQuote && (
                  <div className="flex items-center gap-2 text-xs text-[#655F56]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1B4332]" />
                    Checking Solana pool liquidity &amp; live Jupiter route...
                  </div>
                )}

                {activeQuoteError && (
                  <div className="rounded-2xl bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
                    {activeQuoteError}
                  </div>
                )}

                {activeQuoteData?.liquidity.warning && (
                  <div className="flex items-start gap-2 rounded-2xl bg-[#F8ECD6] p-3 text-xs text-[#9A5B13]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{activeQuoteData.liquidity.warning}</span>
                  </div>
                )}

                {selectedHolding && requiredTokenAmount !== null && (
                  <div className="space-y-1.5 rounded-2xl bg-[#F4EFE6] p-4 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#655F56]">You pay</span>
                      <span className="font-mono-num font-bold text-[#181613]">
                        {requiredTokenAmount.toLocaleString("en-US", {
                          maximumFractionDigits: 6,
                        })}{" "}
                        {selectedHolding.symbol}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#655F56]">Merchant receives</span>
                      <span className="font-mono-num font-bold text-[#1B4332]">
                        {invoice.usdcAmount.toFixed(2)} USDC
                      </span>
                    </div>
                    {!hasEnoughBalance && (
                      <p className="pt-1 font-semibold text-[#A62626]">
                        {balanceCheck?.reason ||
                          `Insufficient ${selectedHolding.symbol} balance in connected wallet.`}
                      </p>
                    )}
                  </div>
                )}

                {error && (
                  <div className="rounded-2xl bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
                    {error}
                  </div>
                )}

                {pendingPayState && (
                  <div className="space-y-2.5 rounded-2xl border border-[#9A5B13]/30 bg-[#F8ECD6] p-3.5 text-xs text-[#9A5B13]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">Transaction submitted — awaiting finality</span>
                      <a
                        href={`https://solscan.io/tx/${pendingPayState.signature}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold underline"
                      >
                        Solscan
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckPendingPay()}
                      disabled={checkingPendingPay}
                      className="sapa-btn-secondary w-full bg-[#FBF9F4] py-2 text-xs text-[#181613] disabled:opacity-50"
                    >
                      {checkingPendingPay ? "Checking..." : "Check Confirmation"}
                    </button>
                  </div>
                )}

                {preparedPayTx && (
                  <div className="rounded-2xl border border-[#1B4332]/25 bg-[#E3F1E9] p-3 text-xs text-[#156141]">
                    Settlement transaction ready — tap <strong>Approve in Wallet</strong> to confirm{" "}
                    {invoice.usdcAmount.toFixed(2)} USDC.
                  </div>
                )}

                {preparedPayTx ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleApprovePay}
                      disabled={paying}
                      className="sapa-btn-primary flex-1 py-3.5 text-sm disabled:opacity-50"
                    >
                      {paying ? "Signing & Settling on Solana..." : "Approve in Wallet"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreparedPayTx(null)}
                      disabled={paying}
                      className="sapa-btn-secondary px-4 py-3.5 text-xs disabled:opacity-50"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handlePreparePay}
                    disabled={
                      preparingPay ||
                      paying ||
                      loadingQuote ||
                      !hasEnoughBalance ||
                      Boolean(activeQuoteData?.liquidity.isLowLiquidity)
                    }
                    className="sapa-btn-primary w-full py-3.5 text-sm disabled:opacity-50"
                  >
                    {preparingPay
                      ? "Preparing Settlement..."
                      : `Prepare & Pay ${invoice.usdcAmount.toFixed(2)} USDC`}
                  </button>
                )}
              </section>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

export default function InvoiceCheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
      <Suspense
        fallback={
          <AppShell title="SAPA Checkout" maxWidth="narrow">
            <div className="sapa-card h-56 animate-pulse" />
          </AppShell>
        }
      >
      <InvoiceCheckoutInner params={params} />
    </Suspense>
  );
}
