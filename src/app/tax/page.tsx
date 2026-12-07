"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Printer,
  ReceiptText,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { formatFiat } from "@/lib/currencies";
import type { MultiFiatRates, TaxReportResponse } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

export default function TaxPage() {
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const [inspectedAddress, setInspectedAddress] = useState("");
  const [addressDraft, setAddressDraft] = useState("");
  const [rates, setRates] = useState<MultiFiatRates | null>(null);
  const [report, setReport] = useState<TaxReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeAddress =
    inspectedAddress.trim() || (connected && publicKey ? publicKey.toBase58() : "");

  const loadTax = useCallback(async (targetAddress: string) => {
    setLoading(true);
    setError(null);
    try {
      const [rRes, tRes] = await Promise.all([
        fetch("/api/rates", { cache: "no-store" }),
        targetAddress
          ? fetch(`/api/tax/${encodeURIComponent(targetAddress)}`, { cache: "no-store" })
          : Promise.resolve(null),
      ]);

      const rJson = (await rRes.json()) as MultiFiatRates & { error?: string };
      if (!rRes.ok) throw new Error(rJson.error || "Failed to load FX rates.");
      setRates(rJson);

      if (tRes) {
        const tJson = (await tRes.json()) as TaxReportResponse & { error?: string };
        if (!tRes.ok) throw new Error(tJson.error || "Failed to load tax ledger.");
        setReport(tJson);
      } else {
        setReport(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load ledger.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadTax(activeAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAddress, loadTax]);

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toFiat = (usd: number) => formatFiat(usd * fx, currency);

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      "Timestamp (UTC)",
      "Source",
      "Description",
      "Token Details",
      "Value (USD)",
      `Value (${currency})`,
      "Solana Tx Signature",
    ];
    const csvRows = [
      headers.join(","),
      ...report.rows.map((r) =>
        [
          r.timestamp,
          r.source,
          `"${r.label.replace(/"/g, '""')}"`,
          `"${r.tokenSummary.replace(/"/g, '""')}"`,
          r.amountUsd.toFixed(4),
          (r.amountUsd * fx).toFixed(2),
          r.txHash,
        ].join(",")
      ),
    ];

    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sapa-tax-report-${shortenAddress(report.walletAddress, 4)}-${currency}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppShell
      title="Receipts & Tax"
      subtitle={`Timestamped freelance invoices and Solana DEX swaps priced in ${currency}.`}
    >
      <div className="space-y-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setInspectedAddress(addressDraft.trim());
          }}
          className="sapa-card-soft no-print flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex flex-1 items-center gap-2 px-2">
            <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
            <input
              type="text"
              value={addressDraft}
              onChange={(e) => setAddressDraft(e.target.value)}
              placeholder="Paste any Solana wallet address for tax ledger..."
              className="font-mono-num min-w-0 flex-1 bg-transparent py-2 text-xs text-[#181613] outline-none"
            />
          </div>
          <button type="submit" className="sapa-btn-primary w-full px-5 py-2 text-xs sm:w-auto">
            Load Ledger
          </button>
        </form>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!activeAddress ? (
          <section className="sapa-card p-6 sm:p-8">
            <span className="sapa-pill">
              <ReceiptText className="h-3.5 w-3.5 text-[#1B4332]" />
              Filing Ready
            </span>
            <h2 className="font-display mt-4 text-2xl font-bold text-[#181613]">
              Connect your Solana wallet
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#655F56]">
              Connect your Mainnet wallet above (or paste any Solana address) to compile
              all settled SAPA invoices and DEX trades into a downloadable CSV or printable
              summary in {currency}.
            </p>
          </section>
        ) : loading && !report ? (
          <div className="sapa-card h-48 animate-pulse" />
        ) : report ? (
          <>
            <section className="sapa-card space-y-5 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="sapa-pill">
                    <ReceiptText className="h-3.5 w-3.5 text-[#1B4332]" />
                    {shortenAddress(report.walletAddress, 5)}
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-[#655F56]">
                    {report.rows.length} records
                  </span>
                </div>

                <div className="no-print flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={report.rows.length === 0}
                    className="sapa-btn-primary px-5 py-2 text-xs disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={report.rows.length === 0}
                    className="sapa-btn-secondary px-5 py-2 text-xs disabled:opacity-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / Save PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-[#EAE2D3]/65 p-4">
                  <p className="text-[11px] font-semibold text-[#655F56]">
                    Invoice Income ({report.totals.paidInvoicesCount})
                  </p>
                  <p className="font-mono-num mt-1 text-lg font-extrabold text-[#156141]">
                    {toFiat(report.totals.invoiceIncomeUsd)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#EAE2D3]/65 p-4">
                  <p className="text-[11px] font-semibold text-[#655F56]">
                    DEX Swap Volume ({report.totals.dexTradesCount})
                  </p>
                  <p className="font-mono-num mt-1 text-lg font-extrabold text-[#181613]">
                    {toFiat(report.totals.dexVolumeUsd)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#EAE2D3]/65 p-4">
                  <p className="text-[11px] font-semibold text-[#655F56]">
                    Realized PnL (CoinGecko)
                  </p>
                  <p
                    className={cn(
                      "font-mono-num mt-1 text-lg font-extrabold",
                      report.totals.realizedPnlUsd >= 0
                        ? "text-[#156141]"
                        : "text-[#A62626]"
                    )}
                  >
                    {report.totals.realizedPnlUsd >= 0 ? "+" : ""}
                    {toFiat(report.totals.realizedPnlUsd)}
                  </p>
                </div>
              </div>
            </section>

            {report.rows.length === 0 ? (
              <div className="sapa-card-soft p-6 text-center text-xs text-[#655F56]">
                No paid SAPA invoices or recent Solana DEX trades found for this wallet yet.
              </div>
            ) : (
              <>
                {/* Mobile Stacked Cards */}
                <div className="space-y-2.5 md:hidden">
                  {report.rows.map((row) => (
                    <div
                      key={row.id}
                      className="sapa-card-soft flex items-center justify-between gap-3 p-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                              row.source === "invoice"
                                ? "bg-[#E3F1E9] text-[#156141]"
                                : "bg-[#EAE2D3] text-[#181613]"
                            )}
                          >
                            {row.source === "invoice" ? "Income" : "Swap"}
                          </span>
                          <p className="truncate text-xs font-bold text-[#181613]">
                            {row.label}
                          </p>
                        </div>
                        <p className="mt-1 truncate text-xs text-[#655F56]">
                          {row.tokenSummary}
                        </p>
                        <p className="font-mono-num mt-0.5 text-[10px] text-[#655F56]">
                          {new Date(row.timestamp).toLocaleString()}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono-num text-sm font-bold text-[#181613]">
                          {toFiat(row.amountUsd)}
                        </p>
                        {row.txHash && (
                          <a
                            href={`https://solscan.io/tx/${row.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B4332]"
                          >
                            Solscan
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop & Tablet Table */}
                <div className="sapa-card hidden overflow-hidden md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5DEC9] bg-[#EAE2D3]/60 text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                      <tr>
                        <th className="px-5 py-3.5">Date</th>
                        <th className="px-5 py-3.5">Type</th>
                        <th className="px-5 py-3.5">Description &amp; Tokens</th>
                        <th className="px-5 py-3.5 text-right">Value ({currency})</th>
                        <th className="px-5 py-3.5 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5DEC9]/70">
                      {report.rows.map((row) => (
                        <tr key={row.id} className="transition hover:bg-[#F4EFE6]/60">
                          <td className="font-mono-num whitespace-nowrap px-5 py-3.5 text-[#655F56]">
                            {new Date(row.timestamp).toLocaleString()}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase",
                                row.source === "invoice"
                                  ? "bg-[#E3F1E9] text-[#156141]"
                                  : "bg-[#EAE2D3] text-[#181613]"
                              )}
                            >
                              {row.source === "invoice" ? "Income" : "Swap"}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-[#181613]">{row.label}</p>
                            <p className="text-[#655F56]">{row.tokenSummary}</p>
                          </td>
                          <td className="font-mono-num whitespace-nowrap px-5 py-3.5 text-right font-bold text-[#181613]">
                            {toFiat(row.amountUsd)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            {row.txHash ? (
                              <a
                                href={`https://solscan.io/tx/${row.txHash}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#1B4332] hover:underline"
                              >
                                Solscan
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-[#655F56]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
