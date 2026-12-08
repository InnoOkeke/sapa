export interface AssetSocialProfile {
  sentimentUpPct: number | null;
  sentimentDownPct: number | null;
  watchlistUsers: number | null;
  gtVerified: boolean;
  channels: {
    twitterHandle: string | null;
    twitterUrl: string | null;
    twitterSearchUrl: string;
    telegramHandle: string | null;
    telegramUrl: string | null;
    discordUrl: string | null;
    redditUrl: string | null;
    farcasterUrl: string | null;
    zoraUrl: string | null;
  };
  resources: {
    websites: string[];
    whitepaperUrl: string | null;
    githubUrls: string[];
    communityUrls: string[];
    explorers: Array<{ label: string; url: string }>;
  };
}

export interface BuildAssetSocialInput {
  mint: string;
  symbol: string;
  coingeckoCoinId?: string | null;
  infoAttr?: {
    websites?: string[] | null;
    twitter_handle?: string | null;
    telegram_handle?: string | null;
    discord_url?: string | null;
    farcaster_url?: string | null;
    zora_url?: string | null;
    gt_verified?: boolean | null;
  } | null;
  coinDetail?: {
    sentiment_votes_up_percentage?: number | null;
    sentiment_votes_down_percentage?: number | null;
    watchlist_portfolio_users?: number | null;
    links?: {
      homepage?: Array<string | null | undefined>;
      whitepaper?: string | null;
      blockchain_site?: Array<string | null | undefined>;
      official_forum_url?: Array<string | null | undefined>;
      chat_url?: Array<string | null | undefined>;
      announcement_url?: Array<string | null | undefined>;
      twitter_screen_name?: string | null;
      telegram_channel_identifier?: string | null;
      subreddit_url?: string | null;
      repos_url?: {
        github?: Array<string | null | undefined>;
      };
    };
  } | null;
}

function sanitizeHttpUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function normalizeUrlKey(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, "");
}

function dedupeUrls(rawUrls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawUrls) {
    const clean = sanitizeHttpUrl(raw);
    if (!clean) continue;
    const key = normalizeUrlKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function cleanTwitterHandle(raw?: string | null): string | null {
  let s = raw?.trim() || "";
  if (!s) return null;
  s = s.replace(/^https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\//i, "");
  s = s.replace(/^@+/, "").split(/[/?#]/)[0]?.trim() || "";
  return s || null;
}

function cleanTelegramHandle(raw?: string | null): string | null {
  let s = raw?.trim() || "";
  if (!s) return null;
  s = s.replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i, "");
  s = s.replace(/^@+/, "").split(/[/?#]/)[0]?.trim() || "";
  return s || null;
}

function toPct(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (val < 0 || val > 100) return null;
  return val;
}

function toNonNegInt(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) return null;
  return Math.trunc(val);
}

function formatExplorerHostLabel(url: string): { host: string; label: string } {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (host.includes("solscan.io")) return { host, label: "Solscan" };
    if (host.includes("coingecko.com")) return { host, label: "CoinGecko" };
    if (host.includes("arkham") || host.includes("arkm.com")) return { host, label: "Arkham" };
    if (host.includes("solana.fm")) return { host, label: "SolanaFM" };
    if (host.includes("explorer.solana.com")) return { host, label: "Solana Explorer" };
    if (host.includes("orbmarkets.io")) return { host, label: "Orb" };
    if (host.includes("solanabeach.io")) return { host, label: "Solana Beach" };
    if (host.includes("oklink.com")) return { host, label: "OKLink" };
    if (host.includes("birdeye.so")) return { host, label: "Birdeye" };
    return { host, label: host };
  } catch {
    return { host: url, label: "Explorer" };
  }
}

/**
 * Builds normalized CoinGecko Social, Community Sentiment, Official Channels,
 * and Project Resource links for any Solana token, stock, or commodity.
 */
export function buildAssetSocialProfile(input: BuildAssetSocialInput): AssetSocialProfile {
  const { mint, symbol, coingeckoCoinId, infoAttr, coinDetail } = input;
  const links = coinDetail?.links;
  const cleanSymbol = symbol.trim().replace(/^\$+/, "") || mint.slice(0, 6);

  const twitterHandle =
    cleanTwitterHandle(infoAttr?.twitter_handle) ||
    cleanTwitterHandle(links?.twitter_screen_name) ||
    null;
  const twitterUrl = twitterHandle ? `https://x.com/${twitterHandle}` : null;
  const twitterSearchUrl = `https://x.com/search?q=${encodeURIComponent(`$${cleanSymbol}`)}&f=live`;

  const telegramHandle =
    cleanTelegramHandle(infoAttr?.telegram_handle) ||
    cleanTelegramHandle(links?.telegram_channel_identifier) ||
    null;
  const telegramUrl = telegramHandle ? `https://t.me/${telegramHandle}` : null;

  const chatUrls = dedupeUrls(links?.chat_url || []);
  const discordFromInfo = sanitizeHttpUrl(infoAttr?.discord_url);
  const discordFromChat =
    chatUrls.find((u) => {
      try {
        return new URL(u).hostname.toLowerCase().includes("discord");
      } catch {
        return false;
      }
    }) || null;
  const discordUrl = discordFromInfo || discordFromChat;

  const redditUrl = sanitizeHttpUrl(links?.subreddit_url);
  const farcasterUrl = sanitizeHttpUrl(infoAttr?.farcaster_url);
  const zoraUrl = sanitizeHttpUrl(infoAttr?.zora_url);

  const websites = dedupeUrls([...(infoAttr?.websites || []), ...(links?.homepage || [])]);
  const whitepaperUrl = sanitizeHttpUrl(links?.whitepaper);
  const githubUrls = dedupeUrls(links?.repos_url?.github || []);

  const nonDiscordChatUrls = chatUrls.filter((u) => {
    try {
      return !new URL(u).hostname.toLowerCase().includes("discord");
    } catch {
      return true;
    }
  });
  const communityUrls = dedupeUrls([
    ...(links?.official_forum_url || []),
    ...(links?.announcement_url || []),
    ...nonDiscordChatUrls,
  ]);

  const explorers: Array<{ label: string; url: string }> = [
    { label: "Solscan", url: `https://solscan.io/token/${mint}` },
  ];
  const seenExplorerHosts = new Set<string>(["solscan.io"]);

  if (coingeckoCoinId) {
    explorers.push({
      label: "CoinGecko",
      url: `https://www.coingecko.com/en/coins/${coingeckoCoinId}`,
    });
    seenExplorerHosts.add("coingecko.com");
  }

  let extraExplorerCount = 0;
  for (const rawSite of links?.blockchain_site || []) {
    if (extraExplorerCount >= 4) break;
    const clean = sanitizeHttpUrl(rawSite);
    if (!clean) continue;
    const { host, label } = formatExplorerHostLabel(clean);
    if (seenExplorerHosts.has(host)) continue;
    seenExplorerHosts.add(host);
    explorers.push({ label, url: clean });
    extraExplorerCount++;
  }

  return {
    sentimentUpPct: toPct(coinDetail?.sentiment_votes_up_percentage),
    sentimentDownPct: toPct(coinDetail?.sentiment_votes_down_percentage),
    watchlistUsers: toNonNegInt(coinDetail?.watchlist_portfolio_users),
    gtVerified: Boolean(infoAttr?.gt_verified),
    channels: {
      twitterHandle,
      twitterUrl,
      twitterSearchUrl,
      telegramHandle,
      telegramUrl,
      discordUrl,
      redditUrl,
      farcasterUrl,
      zoraUrl,
    },
    resources: {
      websites,
      whitepaperUrl,
      githubUrls,
      communityUrls,
      explorers,
    },
  };
}
