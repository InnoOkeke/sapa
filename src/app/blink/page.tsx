"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Loader2,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import { cn } from "@/lib/utils";

interface SolanaActionButton {
  type?: string;
  label: string;
  href: string;
}

interface SolanaActionMetadata {
  type?: string;
  icon?: string;
  title?: string;
  description?: string;
  label?: string;
  disabled?: boolean;
  message?: string;
  links?: {
    actions?: SolanaActionButton[];
  };
}

function resolveSafeActionPath(rawAction: string): { path: string; rawUrl: string } | null {
  if (!rawAction.trim() || typeof window === "undefined") return null;
  let candidate = rawAction.trim();
  if (candidate.startsWith("solana-action:")) {
    candidate = candidate.slice("solana-action:".length);
  }
  try {
    const parsed = new URL(candidate, window.location.origin);
    if (
      parsed.origin !== window.location.origin ||
      !parsed.pathname.startsWith("/api/actions/")
    ) {
      return null;
    }
    const path = `${parsed.pathname}${parsed.search}`;
    return { path, rawUrl: `${window.location.origin}${path}` };
  } catch {
    return null;
  }
}

function BlinkViewerInner() {
  const searchParams = useSearchParams();
  const { connection } = useConnection();
  const { publicKey, connected, wallet, sendTransaction, signTransaction } = useWallet();

  const rawActionParam = searchParams.get("action") || "";
  const resolved = useMemo(() => {
    if (!rawActionParam) return null;
    return resolveSafeActionPath(rawActionParam);
  }, [rawActionParam]);

  const [actionData, setActionData] = useState<SolanaActionMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [runningHref, setRunningHref] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [txMessage, setTxMessage] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const loadAction = useCallback(async () => {
    if (!resolved) {
      setLoading(false);
      setLoadError(
        rawActionParam
          ? "Unsupported or invalid Solana Action URL for this Blink runner."
          : "No ?action= Solana Action URL provided."
      );
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(resolved.path, { cache: "no-store" });
      const json = (await res.json()) as SolanaActionMetadata;
      if (!res.ok) {
        throw new Error(json.message || `Action endpoint returned ${res.status}.`);
      }
      setActionData(json);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load Solana Blink.");
    } finally {
      setLoading(false);
    }
  }, [rawActionParam, resolved]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadAction();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadAction]);

  const executeAction = async (button: SolanaActionButton) => {
    if (!resolved) return;
    if (!connected || !publicKey) {
      setTxError("Please tap Connect Wallet at the top right to execute this Blink.");
      return;
    }

    const safeTarget = resolveSafeActionPath(button.href);
    if (!safeTarget) {
      setTxError("Invalid action href returned by endpoint.");
      return;
    }

    setRunningHref(button.href);
    setTxError(null);
    setTxSig(null);
    setTxMessage(null);

    try {
      const postRes = await fetch(safeTarget.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account: publicKey.toBase58() }),
      });
      const postJson = (await postRes.json()) as {
        transaction?: string;
        message?: string;
      };
      if (!postRes.ok || !postJson.transaction) {
        throw new Error(postJson.message || "Could not build Blink transaction.");
      }

      const { signature: sig, confirmed } = await signAndSendBase64Transaction({
        transactionBase64: postJson.transaction,
        connection,
        sendTransaction,
        signTransaction,
        walletName: wallet?.adapter.name ?? null,
        walletAddress: publicKey.toBase58(),
      });

      const payMatch = resolved.path.match(/^\/api\/actions\/pay\/([^/?#]+)/);
      if (payMatch?.[1] && confirmed) {
        const isSol = safeTarget.path.includes("token=sol");
        await fetch(`/api/invoices/${encodeURIComponent(payMatch[1])}/confirm`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            signature: sig,
            paidByWallet: publicKey.toBase58(),
            paidTokenMint: isSol
              ? "So11111111111111111111111111111111111111112"
              : "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            paidTokenSymbol: isSol ? "SOL" : "USDC",
            paidTokenAmount: 0,
          }),
        }).catch(() => {});
        void loadAction();
      }

      setTxSig(sig);
      setTxMessage(
        confirmed
          ? postJson.message || "Transaction confirmed on Solana Mainnet."
          : postJson.message ||
              "Transaction submitted — check Solscan if confirmation is still finalizing."
      );
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "Blink execution failed.");
    } finally {
      setRunningHref(null);
    }
  };

  const buttons: SolanaActionButton[] =
    actionData?.links?.actions && actionData.links.actions.length > 0
      ? actionData.links.actions
      : actionData?.label && resolved
      ? [{ label: actionData.label, href: resolved.path, type: "transaction" }]
      : [];

  return (
    <AppShell maxWidth="narrow">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="sapa-pill">
            <Zap className="h-3.5 w-3.5 text-[#1B4332]" />
            Solana Actions v2.2 · SAPA Blink
          </span>

          {resolved && (
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(`solana-action:${resolved.rawUrl}`);
                setCopiedUri(true);
                setTimeout(() => setCopiedUri(false), 1800);
              }}
              className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-[11px]"
            >
              {copiedUri ? <Check className="h-3.5 w-3.5 text-[#156141]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUri ? "Copied Action URI" : "Copy solana-action URI"}
            </button>
          )}
        </div>

        {loading ? (
          <div className="sapa-card h-80 animate-pulse" />
        ) : loadError ? (
          <div className="sapa-card space-y-3 p-6 text-xs text-[#A62626]">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">Could not load Solana Blink</p>
                <p className="mt-1 text-[#655F56]">{loadError}</p>
              </div>
            </div>
            <Link href="/pay" className="sapa-btn-secondary inline-flex px-4 py-2 text-xs">
              Back to SAPA Pay
            </Link>
          </div>
        ) : (
          actionData && (
            <section className="sapa-card overflow-hidden p-5 sm:p-6">
              {actionData.icon && (
                <div className="flex justify-center rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={actionData.icon}
                    alt={actionData.title || "Solana Blink"}
                    className="h-28 w-28 rounded-3xl object-contain shadow-xs"
                  />
                </div>
              )}

              <div className="mt-5 space-y-2">
                <p className="font-mono-num text-[11px] font-semibold text-[#655F56]">
                  {resolved?.rawUrl}
                </p>
                <h1 className="font-display text-xl font-extrabold text-[#181613] sm:text-2xl">
                  {actionData.title || "Solana Action"}
                </h1>
                {actionData.description && (
                  <p className="text-sm leading-relaxed text-[#655F56]">
                    {actionData.description}
                  </p>
                )}
              </div>

              {actionData.disabled ? (
                <div className="mt-5 flex items-center justify-center gap-2 rounded-2xl bg-[#E3F1E9] px-4 py-3 text-xs font-bold text-[#156141]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{actionData.label || "Completed"}</span>
                </div>
              ) : (
                <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                  {buttons.map((btn) => {
                    const busy = runningHref === btn.href;
                    const isInfoOnly = btn.type === "message" || btn.type === "post";
                    return (
                      <button
                        key={btn.href}
                        type="button"
                        disabled={Boolean(runningHref) || isInfoOnly}
                        onClick={() => void executeAction(btn)}
                        className={cn(
                          "px-4 py-3 text-xs disabled:opacity-60",
                          isInfoOnly ? "sapa-btn-secondary" : "sapa-btn-primary"
                        )}
                      >
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {busy ? "Signing..." : btn.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {txError && (
                <p className="mt-4 rounded-2xl bg-[#F7E2E0] px-4 py-3 text-xs text-[#A62626]">
                  {txError}
                </p>
              )}

              {txSig && (
                <div className="mt-4 space-y-2 rounded-2xl bg-[#E3F1E9] p-4 text-xs text-[#156141]">
                  <p className="font-bold">{txMessage}</p>
                  <a
                    href={`https://solscan.io/tx/${txSig}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold underline"
                  >
                    View transaction on Solscan
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              <div className="mt-5 border-t border-[#E5DEC9] pt-4">
                <button
                  type="button"
                  onClick={() => setShowJson((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#655F56] hover:text-[#181613]"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showJson ? "Hide Actions v2.2 JSON" : "Inspect Actions v2.2 JSON"}
                </button>
                {showJson && (
                  <pre className="font-mono-num mt-3 overflow-x-auto rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-3 text-[11px] text-[#181613]">
                    {JSON.stringify(actionData, null, 2)}
                  </pre>
                )}
              </div>
            </section>
          )
        )}
      </div>
    </AppShell>
  );
}

export default function BlinkPage() {
  return (
    <Suspense
      fallback={
        <AppShell maxWidth="narrow">
          <div className="sapa-card h-80 animate-pulse" />
        </AppShell>
      }
    >
      <BlinkViewerInner />
    </Suspense>
  );
}
