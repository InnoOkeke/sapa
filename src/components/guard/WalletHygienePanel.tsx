"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { WsolWrapUnwrapCard } from "@/components/swap/WsolWrapUnwrapCard";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import {
  buildWalletHygieneTxInBrowser,
  scanWalletHygieneInBrowser,
} from "@/lib/client-wallet-hygiene";
import { formatFiat, type FiatCurrencyCode } from "@/lib/currencies";
import type { TokenProgramKind, WalletHygieneSummary } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";
import { chunkHygieneTargets, type MintMetadataHint } from "@/lib/wallet-hygiene";

interface HygieneBuildResponse {
  transactionBase64: string;
  instructionCount: number;
  lastValidBlockHeight: number;
  estimatedSolReclaimed: number;
  error?: string;
}

const SOL_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Interactive Wallet Hygiene cards inside Scan My Wallet:
 * 1) Reclaim Rent SOL by closing empty 0-balance SPL / Token-2022 accounts.
 * 2) Inspect & revoke active third-party delegated token approvals.
 * Uses server-provided hygiene when an indexed RPC is configured, or scans
 * directly from the browser against NEXT_PUBLIC_SOLANA_RPC_URL (PublicNode).
 */
export function WalletHygienePanel({
  walletAddress,
  serverHygiene,
  candidateMints,
  metadataByMint,
  solFiatPrice,
  currency,
  onActionComplete,
}: {
  walletAddress: string;
  serverHygiene: WalletHygieneSummary | null;
  candidateMints?: string[];
  metadataByMint?: Record<string, MintMetadataHint>;
  solFiatPrice: number | null;
  currency: FiatCurrencyCode;
  onActionComplete: () => Promise<void> | void;
}) {
  const { connection } = useConnection();
  const { sendTransaction, signTransaction, wallet } = useWallet();

  const [browserHygiene, setBrowserHygiene] = useState<WalletHygieneSummary | null>(null);
  const [scanningHygiene, setScanningHygiene] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [extraMintInput, setExtraMintInput] = useState("");
  const [extraMints, setExtraMints] = useState<string[]>([]);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [txResult, setTxResult] = useState<{
    signature: string;
    confirmed: boolean;
    message: string;
  } | null>(null);

  const runBrowserScan = useCallback(
    async (customExtras?: string[]) => {
      if (!walletAddress || serverHygiene) return;
      setScanningHygiene(true);
      setScanError(null);
      try {
        const result = await scanWalletHygieneInBrowser({
          walletAddress,
          candidateMints,
          extraMints: customExtras ?? extraMints,
          metadataByMint,
        });
        setBrowserHygiene(result);
      } catch (err) {
        setScanError(
          err instanceof Error
            ? err.message
            : "Could not inspect token accounts on Solana RPC."
        );
      } finally {
        setScanningHygiene(false);
      }
    },
    [candidateMints, extraMints, metadataByMint, serverHygiene, walletAddress]
  );

  useEffect(() => {
    if (serverHygiene || !walletAddress) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setScanningHygiene(true);
      setScanError(null);
      try {
        const result = await scanWalletHygieneInBrowser({
          walletAddress,
          candidateMints,
          extraMints,
          metadataByMint,
        });
        if (!cancelled) {
          setBrowserHygiene(result);
        }
      } catch (err) {
        if (!cancelled) {
          setScanError(
            err instanceof Error
              ? err.message
              : "Could not inspect token accounts on Solana RPC."
          );
        }
      } finally {
        if (!cancelled) {
          setScanningHygiene(false);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [candidateMints, extraMints, metadataByMint, serverHygiene, walletAddress]);

  const hygiene = serverHygiene ?? browserHygiene;

  const handleCheckExtraMint = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extraMintInput.trim();
    if (!SOL_MINT_REGEX.test(cleaned)) {
      setActionError("Enter a valid Solana token mint address to check.");
      return;
    }
    setActionError(null);
    const nextExtras = extraMints.includes(cleaned) ? extraMints : [cleaned, ...extraMints];
    setExtraMints(nextExtras);
    setExtraMintInput("");
    if (!serverHygiene) {
      await runBrowserScan(nextExtras);
    }
  };

  const executeHygiene = async (params: {
    key: string;
    action: "reclaim_sol" | "revoke_approvals";
    targets: Array<{ tokenAccount: string; program: TokenProgramKind }>;
    successLabel: string;
  }) => {
    if (busyKey) return;
    setBusyKey(params.key);
    setActionError(null);
    setTxResult(null);

    try {
      let buildJson: HygieneBuildResponse;
      if (hygiene?.scanSource === "indexed_rpc") {
        const res = await fetch("/api/shield/wallet/hygiene", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            walletAddress,
            action: params.action,
            targets: params.targets,
          }),
        });
        buildJson = (await res.json()) as HygieneBuildResponse;
        if (!res.ok || !buildJson.transactionBase64) {
          throw new Error(buildJson.error || "Could not prepare Solana transaction.");
        }
      } else {
        buildJson = await buildWalletHygieneTxInBrowser({
          walletAddress,
          action: params.action,
          targets: params.targets,
        });
      }

      const { signature, confirmed } = await signAndSendBase64Transaction({
        transactionBase64: buildJson.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
        walletName: wallet?.adapter.name,
        walletAddress,
      });

      const detailNote =
        params.action === "reclaim_sol" && buildJson.estimatedSolReclaimed > 0
          ? `Reclaimed ~${buildJson.estimatedSolReclaimed.toFixed(4)} SOL across ${buildJson.instructionCount} account${buildJson.instructionCount === 1 ? "" : "s"}.`
          : `${params.successLabel} (${buildJson.instructionCount} account${buildJson.instructionCount === 1 ? "" : "s"}).`;

      setTxResult({
        signature,
        confirmed,
        message: detailNote,
      });

      if (!serverHygiene) {
        await runBrowserScan();
      }
      await Promise.resolve(onActionComplete());
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Transaction cancelled or failed.");
    } finally {
      setBusyKey(null);
    }
  };

  if (!hygiene && scanningHygiene) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="sapa-card h-52 animate-pulse" />
        <div className="sapa-card h-52 animate-pulse" />
      </div>
    );
  }

  if (!hygiene && scanError) {
    return (
      <div className="sapa-card-soft flex flex-wrap items-center justify-between gap-3 border-[#9A5B13]/25 bg-[#F8ECD6]/55 p-4 text-xs">
        <div>
          <p className="font-bold text-[#181613]">Reclaim Rent SOL &amp; Token Approvals</p>
          <p className="mt-0.5 text-[#655F56]">{scanError}</p>
        </div>
        <button
          type="button"
          onClick={() => void runBrowserScan()}
          className="sapa-btn-secondary min-h-[34px] px-3.5 py-1.5 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  if (!hygiene) return null;

  const closeBatches = chunkHygieneTargets(hygiene.closeableAccounts, 10);
  const firstCloseBatch = closeBatches[0] || [];
  const firstCloseBatchSol = firstCloseBatch.reduce((acc, a) => acc + a.reclaimableSol, 0);

  const revocableApprovals = hygiene.approvals.filter((a) => a.canRevoke);
  const revokeBatches = chunkHygieneTargets(revocableApprovals, 10);
  const firstRevokeBatch = revokeBatches[0] || [];

  const totalFiatText =
    solFiatPrice && solFiatPrice > 0 && hygiene.totalReclaimableSol > 0
      ? formatFiat(hygiene.totalReclaimableSol * solFiatPrice, currency)
      : null;

  return (
    <div className="space-y-3">
      {actionError && (
        <div className="flex items-start gap-2 rounded-2xl bg-[#F7E2E0] p-3.5 text-xs text-[#A62626]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {txResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#156141]/30 bg-[#E3F1E9]/70 px-4 py-3 text-xs text-[#156141]">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {txResult.message} {txResult.confirmed ? "(Confirmed)" : "(Submitted)"}
            </span>
          </div>
          <a
            href={`https://solscan.io/tx/${txResult.signature}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold underline"
          >
            Solscan
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Card 1: Reclaim Rent SOL */}
        <section className="sapa-card flex flex-col justify-between space-y-4 p-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                <Coins className="h-4 w-4" />
                Reclaim Rent SOL
              </span>
              <span
                className={cn(
                  "font-mono-num rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase",
                  hygiene.closeableAccounts.length > 0
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : "bg-[#EAE2D3] text-[#655F56]"
                )}
              >
                {hygiene.closeableAccounts.length} empty
              </span>
            </div>

            <div>
              <p className="font-display font-mono-num text-2xl font-extrabold text-[#181613]">
                +{hygiene.totalReclaimableSol.toFixed(5)} SOL
                {totalFiatText && (
                  <span className="ml-2 text-sm font-bold text-[#156141]">
                    ({totalFiatText})
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-[#655F56]">
                {hygiene.closeableAccounts.length > 0
                  ? `${hygiene.closeableAccounts.length} empty token account${hygiene.closeableAccounts.length === 1 ? "" : "s"} holding refundable Solana rent.`
                  : "No 0-balance token accounts trapping SOL."}
                {hygiene.skippedUncloseableEmptyCount > 0 &&
                  ` (${hygiene.skippedUncloseableEmptyCount} locked/withheld skipped.)`}
              </p>
            </div>

            {hygiene.closeableAccounts.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void executeHygiene({
                    key: "reclaim-batch",
                    action: "reclaim_sol",
                    targets: firstCloseBatch.map((a) => ({
                      tokenAccount: a.tokenAccount,
                      program: a.program,
                    })),
                    successLabel: "Rent SOL reclaimed",
                  })
                }
                className="sapa-btn-primary min-h-[40px] w-full px-4 py-2 text-xs disabled:opacity-50"
              >
                {busyKey === "reclaim-batch" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Approve in Wallet...
                  </>
                ) : (
                  <>
                    <Coins className="h-3.5 w-3.5" />
                    Reclaim +{firstCloseBatchSol.toFixed(4)} SOL ({firstCloseBatch.length} acct
                    {firstCloseBatch.length === 1 ? "" : "s"})
                  </>
                )}
              </button>
            )}
          </div>

          <div className="space-y-3">
            {hygiene.closeableAccounts.length > 0 ? (
              <>
                <div className="max-h-52 divide-y divide-[#E5DEC9]/70 overflow-y-auto rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4]">
                  {hygiene.closeableAccounts.map((acc) => {
                    const rowKey = `close:${acc.tokenAccount}`;
                    return (
                      <div
                        key={acc.tokenAccount}
                        className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {acc.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={acc.imageUrl}
                              alt={acc.symbol || acc.mint}
                              className="h-7 w-7 shrink-0 rounded-full border border-[#E5DEC9] object-cover"
                            />
                          ) : (
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[10px] font-bold text-[#181613]">
                              {(acc.symbol || acc.mint).slice(0, 3)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-bold text-[#181613]">
                                {acc.symbol || shortenAddress(acc.mint, 4)}
                              </span>
                              <span className="rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#655F56]">
                                {acc.program === "token-2022" ? "T22" : "SPL"}
                              </span>
                            </div>
                            <p className="font-mono-num text-[10px] text-[#156141]">
                              +{acc.reclaimableSol.toFixed(5)} SOL
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() =>
                            void executeHygiene({
                              key: rowKey,
                              action: "reclaim_sol",
                              targets: [
                                {
                                  tokenAccount: acc.tokenAccount,
                                  program: acc.program,
                                },
                              ],
                              successLabel: "Account closed",
                            })
                          }
                          className="sapa-btn-secondary min-h-[30px] shrink-0 px-3 py-1 text-[11px] disabled:opacity-50"
                        >
                          {busyKey === rowKey ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            "Close"
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#655F56]">
                  Only 0-balance accounts are listed. Closing returns rent SOL directly to your
                  wallet and never touches held tokens.
                </p>
              </>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-[#156141]/25 bg-[#E3F1E9]/45 px-3.5 py-3 text-xs font-semibold text-[#156141]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                All clean — zero empty token accounts locking your SOL.
              </div>
            )}

            {!serverHygiene && (
              <form onSubmit={handleCheckExtraMint} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={extraMintInput}
                  onChange={(e) => setExtraMintInput(e.target.value)}
                  placeholder="Paste an old token mint to check rent..."
                  className="sapa-input min-w-0 flex-1 bg-[#FBF9F4] px-3 py-1.5 text-[11px] text-[#181613] outline-none"
                />
                <button
                  type="submit"
                  disabled={scanningHygiene}
                  className="sapa-btn-secondary min-h-[32px] shrink-0 px-3 py-1 text-[11px] disabled:opacity-50"
                >
                  {scanningHygiene ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <>
                      <Plus className="h-3 w-3" />
                      Check
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Card 2: Active Token Approvals (Delegates) */}
        <section className="sapa-card flex flex-col justify-between space-y-4 p-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                <KeyRound className="h-4 w-4" />
                Token Approvals
              </span>
              <span
                className={cn(
                  "font-mono-num rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase",
                  hygiene.activeApprovalCount > 0
                    ? "bg-[#F8ECD6] text-[#9A5B13]"
                    : "bg-[#E3F1E9] text-[#156141]"
                )}
              >
                {hygiene.activeApprovalCount} active
              </span>
            </div>

            <p className="text-xs leading-relaxed text-[#655F56]">
              {hygiene.activeApprovalCount > 0
                ? "Third-party spender addresses below still have delegated spending permission on these token accounts."
                : "No active third-party token delegates detected across your SPL or Token-2022 accounts."}
            </p>

            {firstRevokeBatch.length > 1 && (
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void executeHygiene({
                    key: "revoke-batch",
                    action: "revoke_approvals",
                    targets: firstRevokeBatch.map((a) => ({
                      tokenAccount: a.tokenAccount,
                      program: a.program,
                    })),
                    successLabel: "Approvals revoked",
                  })
                }
                className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#F7E2E0] px-4 py-2 text-xs font-bold text-[#A62626] transition hover:bg-[#A62626] hover:text-[#FBF9F4] disabled:opacity-50"
              >
                {busyKey === "revoke-batch" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Approve in Wallet...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-3.5 w-3.5" />
                    Revoke All ({firstRevokeBatch.length})
                  </>
                )}
              </button>
            )}
          </div>

          {hygiene.approvals.length > 0 ? (
            <div className="max-h-56 divide-y divide-[#E5DEC9]/70 overflow-y-auto rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4]">
              {hygiene.approvals.map((app) => {
                const rowKey = `revoke:${app.tokenAccount}`;
                return (
                  <div
                    key={app.tokenAccount}
                    className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-bold text-[#181613]">
                          {app.symbol || shortenAddress(app.mint, 4)}
                        </span>
                        {app.isUnlimited && (
                          <span className="rounded-full bg-[#F7E2E0] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#A62626]">
                            Unlimited
                          </span>
                        )}
                        <span className="rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#655F56]">
                          {app.program === "token-2022" ? "T22" : "SPL"}
                        </span>
                      </div>
                      <p className="font-mono-num mt-0.5 truncate text-[10px] text-[#655F56]">
                        Spender:{" "}
                        <a
                          href={`https://solscan.io/account/${app.delegate}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#1B4332] underline"
                        >
                          {shortenAddress(app.delegate, 4)}
                        </a>{" "}
                        · Limit{" "}
                        {app.isUnlimited
                          ? "Unlimited"
                          : app.delegatedUiAmount.toLocaleString("en-US", {
                              maximumFractionDigits: 4,
                            })}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={!app.canRevoke || Boolean(busyKey)}
                      onClick={() =>
                        void executeHygiene({
                          key: rowKey,
                          action: "revoke_approvals",
                          targets: [
                            {
                              tokenAccount: app.tokenAccount,
                              program: app.program,
                            },
                          ],
                          successLabel: "Approval revoked",
                        })
                      }
                      className="inline-flex min-h-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#F7E2E0] px-3 py-1 text-[11px] font-bold text-[#A62626] transition hover:bg-[#A62626] hover:text-[#FBF9F4] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyKey === rowKey ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : app.canRevoke ? (
                        "Revoke"
                      ) : (
                        "Frozen"
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-2xl border border-[#156141]/25 bg-[#E3F1E9]/45 px-3.5 py-3 text-xs font-semibold text-[#156141]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              All clean — zero active token delegate approvals found.
            </div>
          )}
        </section>
      </div>

      <WsolWrapUnwrapCard
        onSuccess={() => {
          onActionComplete?.();
        }}
      />

      {hygiene.scanSource === "publicnode_discovery" && (
        <p className="px-1 text-[11px] text-[#655F56]">
          Scanned directly via PublicNode RPC across held tokens, recent transactions &amp; swap
          history.
        </p>
      )}
    </div>
  );
}
