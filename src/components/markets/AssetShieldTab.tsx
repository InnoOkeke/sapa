"use client";

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  History,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { TokenShieldReport } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

export function AssetShieldTab({ shield }: { shield: TokenShieldReport }) {
  return (
    <section className="space-y-4">
      <div
        className={cn(
          "sapa-card p-5 sm:p-6",
          shield.verdict === "SAFE" && "border-[#156141]/35 bg-[#E3F1E9]/60",
          shield.verdict === "CAUTION" && "border-[#9A5B13]/35 bg-[#F8ECD6]/60",
          shield.verdict === "AVOID" && "border-[#A62626]/35 bg-[#F7E2E0]/60"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1B4332]" />
            <h2 className="font-display text-lg font-extrabold text-[#181613]">
              SAPA Shield Guard Report
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "rounded-full px-3 py-1 text-xs font-extrabold",
                shield.verdict === "SAFE" && "bg-[#156141] text-[#FBF9F4]",
                shield.verdict === "CAUTION" && "bg-[#9A5B13] text-[#FBF9F4]",
                shield.verdict === "AVOID" && "bg-[#A62626] text-[#FBF9F4]"
              )}
            >
              {shield.verdict}
            </span>
            <span className="font-mono-num rounded-full bg-[#FBF9F4] px-2.5 py-1 text-xs font-bold text-[#181613]">
              Score {shield.riskScore}/100
            </span>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#FBF9F4]/80">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              shield.verdict === "SAFE"
                ? "bg-[#156141]"
                : shield.verdict === "CAUTION"
                ? "bg-[#9A5B13]"
                : "bg-[#A62626]"
            )}
            style={{ width: `${Math.max(4, shield.riskScore)}%` }}
          />
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[#655F56]">
          {shield.verdictSummary}
        </p>
        {shield.history?.trend === "worsened" && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
            <History className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>Risk worsened since previous scan:</strong> shifted from{" "}
              {shield.history.previousVerdict} ({shield.history.previousRiskScore}/100) to{" "}
              {shield.verdict} ({shield.riskScore}/100).
            </span>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {shield.checks.map((c) => (
            <div key={c.key} className="rounded-2xl bg-[#FBF9F4] p-3.5">
              <div className="flex items-start gap-2">
                {c.status === "good" && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#156141]" />
                )}
                {c.status === "warn" && (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                )}
                {c.status === "bad" && (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A62626]" />
                )}
                {c.status === "unknown" && (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#655F56]" />
                )}
                <p className="text-xs font-bold text-[#181613]">{c.label}</p>
              </div>
              <p className="font-mono-num mt-1.5 text-xs font-bold text-[#1B4332]">
                {c.value}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#655F56]">
                {c.explanation}
              </p>
              {c.whyItMatters && (
                <p className="mt-1.5 border-t border-[#E5DEC9]/70 pt-1.5 text-[10px] leading-relaxed text-[#655F56]">
                  {c.whyItMatters}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {shield.topHolders.length > 0 && (
        <div className="sapa-card-soft p-5">
          <h3 className="font-display text-base font-bold text-[#181613]">
            Top Holders
          </h3>
          <div className="mt-3 space-y-2.5">
            {shield.topHolders.slice(0, 5).map((h) => (
              <div key={`${h.rank}-${h.address}`} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-num text-[#655F56]">
                    #{h.rank} {h.label || shortenAddress(h.address, 5)}
                  </span>
                  <span className="font-mono-num font-bold text-[#181613]">
                    {h.percentage.toFixed(2)}%
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#EAE2D3]">
                  <div
                    className="h-full rounded-full bg-[#1B4332]"
                    style={{
                      width: `${Math.min(100, Math.max(2, h.percentage))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
