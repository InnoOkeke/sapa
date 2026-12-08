import assert from "node:assert/strict";
import test from "node:test";
import { buildAssetSocialProfile } from "../src/lib/asset-social.ts";

test("buildAssetSocialProfile normalizes CoinGecko sentiment, watchlist, channels, and resources", () => {
  const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
  const profile = buildAssetSocialProfile({
    mint,
    symbol: "JUP",
    coingeckoCoinId: "jupiter-exchange-solana",
    infoAttr: {
      twitter_handle: "@JupiterExchange",
      telegram_handle: "https://t.me/jup_marketing",
      discord_url: null,
      farcaster_url: "https://warpcast.com/jupiter",
      zora_url: "https://zora.co/@jupiter",
      websites: ["https://jup.ag/"],
      gt_verified: true,
    },
    coinDetail: {
      sentiment_votes_up_percentage: 75,
      sentiment_votes_down_percentage: 25,
      watchlist_portfolio_users: 139021,
      links: {
        homepage: ["https://jup.ag", "https://station.jup.ag"],
        whitepaper: "https://station.jup.ag/whitepaper.pdf",
        blockchain_site: [
          `https://solscan.io/token/${mint}`,
          "https://intel.arkm.com/explorer/token/jupiter-exchange-solana",
          "https://solana.fm/address/JUP",
        ],
        official_forum_url: ["https://www.jupresear.ch/"],
        chat_url: ["https://discord.com/invite/jup", "https://station.jup.ag/blog/"],
        announcement_url: [],
        twitter_screen_name: "JupiterExchange",
        telegram_channel_identifier: "jup_marketing",
        subreddit_url: "https://www.reddit.com/r/jupiter",
        repos_url: {
          github: ["https://github.com/jup-ag"],
        },
      },
    },
  });

  assert.equal(profile.sentimentUpPct, 75);
  assert.equal(profile.sentimentDownPct, 25);
  assert.equal(profile.watchlistUsers, 139021);
  assert.equal(profile.gtVerified, true);

  assert.equal(profile.channels.twitterHandle, "JupiterExchange");
  assert.equal(profile.channels.twitterUrl, "https://x.com/JupiterExchange");
  assert.equal(profile.channels.twitterSearchUrl, "https://x.com/search?q=%24JUP&f=live");
  assert.equal(profile.channels.telegramHandle, "jup_marketing");
  assert.equal(profile.channels.telegramUrl, "https://t.me/jup_marketing");
  assert.equal(profile.channels.discordUrl, "https://discord.com/invite/jup");
  assert.equal(profile.channels.redditUrl, "https://www.reddit.com/r/jupiter");
  assert.equal(profile.channels.farcasterUrl, "https://warpcast.com/jupiter");
  assert.equal(profile.channels.zoraUrl, "https://zora.co/@jupiter");

  assert.deepEqual(profile.resources.websites, ["https://jup.ag/", "https://station.jup.ag/"]);
  assert.equal(profile.resources.whitepaperUrl, "https://station.jup.ag/whitepaper.pdf");
  assert.deepEqual(profile.resources.githubUrls, ["https://github.com/jup-ag"]);
  assert.deepEqual(profile.resources.communityUrls, [
    "https://www.jupresear.ch/",
    "https://station.jup.ag/blog/",
  ]);
  assert.deepEqual(
    profile.resources.explorers.map((e) => e.label),
    ["Solscan", "CoinGecko", "Arkham", "SolanaFM"]
  );
});

test("buildAssetSocialProfile handles unverified token with missing CoinGecko coin detail", () => {
  const mint = "So11111111111111111111111111111111111111112";
  const profile = buildAssetSocialProfile({
    mint,
    symbol: "MEME",
    coingeckoCoinId: null,
    infoAttr: null,
    coinDetail: null,
  });

  assert.equal(profile.sentimentUpPct, null);
  assert.equal(profile.sentimentDownPct, null);
  assert.equal(profile.watchlistUsers, null);
  assert.equal(profile.gtVerified, false);
  assert.equal(profile.channels.twitterHandle, null);
  assert.equal(profile.channels.twitterUrl, null);
  assert.equal(profile.channels.twitterSearchUrl, "https://x.com/search?q=%24MEME&f=live");
  assert.equal(profile.resources.explorers.length, 1);
  assert.equal(profile.resources.explorers[0].label, "Solscan");
});
