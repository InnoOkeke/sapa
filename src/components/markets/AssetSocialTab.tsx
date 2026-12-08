"use client";

import {
  BadgeCheck,
  BookOpen,
  Code2,
  Compass,
  ExternalLink,
  FileText,
  Globe,
  MessageCircle,
  Search,
  ThumbsDown,
  ThumbsUp,
  Users,
} from "lucide-react";
import type { AssetDetailResponse, AssetSocialProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

function cleanHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

function buildFallbackSocial(detail: AssetDetailResponse): AssetSocialProfile {
  const cleanSymbol = detail.symbol.trim().replace(/^\$+/, "") || detail.mint.slice(0, 6);
  const explorers: Array<{ label: string; url: string }> = [
    { label: "Solscan", url: detail.links.solscan },
  ];
  if (detail.links.coingecko) {
    explorers.push({ label: "CoinGecko", url: detail.links.coingecko });
  }
  const handleMatch = detail.links.twitter?.match(/x\.com\/([^/?#]+)/i);

  return {
    sentimentUpPct: null,
    sentimentDownPct: null,
    watchlistUsers: null,
    gtVerified: detail.verified,
    channels: {
      twitterHandle: handleMatch?.[1] || null,
      twitterUrl: detail.links.twitter,
      twitterSearchUrl: `https://x.com/search?q=${encodeURIComponent(`$${cleanSymbol}`)}&f=live`,
      telegramHandle: detail.links.telegram?.match(/t\.me\/([^/?#]+)/i)?.[1] || null,
      telegramUrl: detail.links.telegram,
      discordUrl: detail.links.discord,
      redditUrl: null,
      farcasterUrl: null,
      zoraUrl: null,
    },
    resources: {
      websites: detail.links.website ? [detail.links.website] : [],
      whitepaperUrl: null,
      githubUrls: [],
      communityUrls: [],
      explorers,
    },
  };
}

/**
 * Displays CoinGecko Community Sentiment, Watchlist Reach, Verified Official Channels,
 * and Project/Explorer links inside Asset Details.
 */
export function AssetSocialTab({ detail }: { detail: AssetDetailResponse }) {
  const social = detail.social ?? buildFallbackSocial(detail);
  const { sentimentUpPct, sentimentDownPct, watchlistUsers, gtVerified, channels, resources } =
    social;

  const hasSentiment = sentimentUpPct !== null && sentimentDownPct !== null;
  const upWidth = hasSentiment ? Math.min(100, Math.max(0, sentimentUpPct)) : 50;
  const sentimentLabel = !hasSentiment
    ? null
    : sentimentUpPct >= 60
      ? "Bullish Majority"
      : sentimentUpPct <= 40
        ? "Bearish Majority"
        : "Split Sentiment";

  const channelCards: Array<{
    key: string;
    label: string;
    subtitle: string;
    url: string;
    badge?: string;
  }> = [];

  if (channels.twitterUrl) {
    channelCards.push({
      key: "x",
      label: "X (Twitter)",
      subtitle: channels.twitterHandle ? `@${channels.twitterHandle}` : "Official X Account",
      url: channels.twitterUrl,
      badge: gtVerified ? "Verified" : undefined,
    });
  }

  channelCards.push({
    key: "x-search",
    label: `Live $${detail.symbol} on X`,
    subtitle: "Search latest community posts & discussions",
    url: channels.twitterSearchUrl,
    badge: "Live Posts",
  });

  if (channels.telegramUrl) {
    channelCards.push({
      key: "telegram",
      label: "Telegram",
      subtitle: channels.telegramHandle ? `@${channels.telegramHandle}` : "Official Channel",
      url: channels.telegramUrl,
    });
  }

  if (channels.discordUrl) {
    channelCards.push({
      key: "discord",
      label: "Discord",
      subtitle: "Official Community Server",
      url: channels.discordUrl,
    });
  }

  if (channels.redditUrl) {
    channelCards.push({
      key: "reddit",
      label: "Reddit",
      subtitle: cleanHostLabel(channels.redditUrl),
      url: channels.redditUrl,
    });
  }

  if (channels.farcasterUrl) {
    channelCards.push({
      key: "farcaster",
      label: "Farcaster",
      subtitle: "Official Farcaster Channel",
      url: channels.farcasterUrl,
    });
  }

  if (channels.zoraUrl) {
    channelCards.push({
      key: "zora",
      label: "Zora",
      subtitle: "Official Zora Profile",
      url: channels.zoraUrl,
    });
  }

  const hasResources =
    resources.websites.length > 0 ||
    Boolean(resources.whitepaperUrl) ||
    resources.githubUrls.length > 0 ||
    resources.communityUrls.length > 0 ||
    resources.explorers.length > 0;

  return (
    <div className="space-y-5">
      {/* Row 1: Community Sentiment & Watchlist Reach */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="sapa-card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
              <ThumbsUp className="h-4 w-4" />
              Community Sentiment
            </span>
            {sentimentLabel && (
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase",
                  sentimentUpPct! >= 60
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : sentimentUpPct! <= 40
                      ? "bg-[#F7E2E0] text-[#A62626]"
                      : "bg-[#EAE2D3] text-[#181613]"
                )}
              >
                {sentimentLabel}
              </span>
            )}
          </div>

          {hasSentiment ? (
            <div className="space-y-2.5">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-[#655F56]">Bullish</p>
                  <p className="font-mono-num text-xl font-extrabold text-[#156141]">
                    {sentimentUpPct!.toFixed(1)}%
                  </p>
                </div>
                <div className="text-right">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#655F56]">
                    <ThumbsDown className="h-3 w-3" />
                    Bearish
                  </p>
                  <p className="font-mono-num text-xl font-extrabold text-[#A62626]">
                    {sentimentDownPct!.toFixed(1)}%
                  </p>
                </div>
              </div>

              <div className="flex h-2.5 overflow-hidden rounded-full bg-[#F7E2E0]">
                <div
                  className="h-full bg-[#156141] transition-all"
                  style={{ width: `${upWidth}%` }}
                />
              </div>

              <p className="text-[11px] text-[#655F56]">
                Live community vote split on CoinGecko for {detail.symbol}.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#E5DEC9] bg-[#F4EFE6]/60 px-3.5 py-4 text-xs text-[#655F56]">
              No CoinGecko sentiment votes recorded yet for {detail.symbol}.
            </div>
          )}
        </section>

        <section className="sapa-card flex flex-col justify-between space-y-3 p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                <Users className="h-4 w-4" />
                CoinGecko Reach
              </span>
              {gtVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F1E9] px-2.5 py-0.5 text-[10px] font-bold text-[#156141]">
                  <BadgeCheck className="h-3 w-3" />
                  Verified Metadata
                </span>
              ) : (
                <span className="rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[10px] font-bold text-[#655F56]">
                  Unverified
                </span>
              )}
            </div>

            <p className="font-display font-mono-num mt-3 text-2xl font-extrabold text-[#181613]">
              {watchlistUsers !== null ? watchlistUsers.toLocaleString("en-US") : "—"}
            </p>
            <p className="mt-0.5 text-xs text-[#655F56]">
              {watchlistUsers !== null
                ? `CoinGecko portfolios tracking ${detail.symbol}`
                : `Watchlist count not indexed for ${detail.symbol} yet.`}
            </p>
          </div>

          {detail.links.coingecko && (
            <a
              href={detail.links.coingecko}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-[#1B4332] hover:underline"
            >
              View community page on CoinGecko
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </section>
      </div>

      {/* Row 2: Official Social Channels */}
      <section className="sapa-card space-y-3.5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
            <MessageCircle className="h-4 w-4" />
            Official Social Channels
          </span>
          <span className="text-[11px] font-semibold text-[#655F56]">Via CoinGecko</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {channelCards.map((ch) => (
            <a
              key={ch.key}
              href={ch.url}
              target="_blank"
              rel="noopener noreferrer"
              className="sapa-card-soft group flex items-center justify-between gap-3 p-3.5 transition hover:border-[#1B4332]/40"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAE2D3] text-[#1B4332]">
                  {ch.key === "x-search" ? (
                    <Search className="h-4 w-4" />
                  ) : (
                    <MessageCircle className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-extrabold text-[#181613] group-hover:text-[#1B4332]">
                      {ch.label}
                    </p>
                    {ch.badge && (
                      <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[9px] font-bold uppercase text-[#156141]">
                        {ch.badge}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-[#655F56]">{ch.subtitle}</p>
                </div>
              </div>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#655F56]" />
            </a>
          ))}
        </div>
      </section>

      {/* Row 3: Website, Whitepaper, GitHub, Blogs & Explorers */}
      {hasResources && (
        <section className="sapa-card space-y-4 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#1B4332]" />
            <h2 className="font-display text-base font-bold text-[#181613]">
              Project Links &amp; Explorers
            </h2>
          </div>

          <div className="space-y-3">
            {(resources.websites.length > 0 || resources.whitepaperUrl) && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                  Website &amp; Docs
                </p>
                <div className="flex flex-wrap gap-2">
                  {resources.websites.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <Globe className="h-3 w-3 text-[#1B4332]" />
                      {cleanHostLabel(url)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                  {resources.whitepaperUrl && (
                    <a
                      href={resources.whitepaperUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <FileText className="h-3 w-3 text-[#1B4332]" />
                      Whitepaper
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {(resources.githubUrls.length > 0 || resources.communityUrls.length > 0) && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                  GitHub &amp; Blogs
                </p>
                <div className="flex flex-wrap gap-2">
                  {resources.githubUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <Code2 className="h-3 w-3 text-[#1B4332]" />
                      GitHub ({cleanHostLabel(url)})
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                  {resources.communityUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <BookOpen className="h-3 w-3 text-[#1B4332]" />
                      {cleanHostLabel(url)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {resources.explorers.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                  On-Chain Explorers
                </p>
                <div className="flex flex-wrap gap-2">
                  {resources.explorers.map((exp) => (
                    <a
                      key={exp.url}
                      href={exp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                    >
                      <Compass className="h-3 w-3 text-[#1B4332]" />
                      {exp.label}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
