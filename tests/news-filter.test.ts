import assert from "node:assert/strict";
import test from "node:test";
import {
  filterCleanEnglishNews,
  hasNonEnglishSourceTag,
  isBlockedNewsSource,
  isEnglishHeadline,
  shouldIncludeNewsArticle,
} from "../src/lib/news-filter.ts";

test("isBlockedNewsSource blocks Tree News across sourceName, url, author, and title prefix", () => {
  assert.equal(
    isBlockedNewsSource({
      sourceName: "Tree News",
      url: "https://www.bloomberg.com/news/newsletters/2026-12-08/bitcoin",
      title: "BLOOMBERG: Bitcoin Traders Remain on Edge After Rout",
    }),
    true
  );

  assert.equal(
    isBlockedNewsSource({
      sourceName: "Aggregator",
      url: "https://tree.news/preview_article?id=1796713202327",
      title: "Binance Will Support Fusionist Contract Swap",
    }),
    true
  );

  assert.equal(
    isBlockedNewsSource({
      sourceName: "Unknown Wire",
      url: "https://news.treeofalpha.com/article/123",
      title: "Major Exchange Listing Notice",
    }),
    true
  );

  assert.equal(
    isBlockedNewsSource({
      sourceName: "Upbit",
      url: "https://upbit.com/service_center/notice?id=6871",
      author: "tree",
      title: "Upbit Listing Notice",
    }),
    true
  );

  assert.equal(
    isBlockedNewsSource({
      sourceName: "Wire",
      url: "https://example.com/news",
      title: "[Tree News]: OKX to list SOXXUSD Equity X-Perps",
    }),
    true
  );

  assert.equal(
    isBlockedNewsSource({
      sourceName: "CryptoPotato",
      url: "https://cryptopotato.com/bitcoin-analysis",
      author: "Dimitar Dzhondzhorov",
      title: "Bitcoin ETF Inflows Surge Past Record High",
    }),
    false
  );
});

test("hasNonEnglishSourceTag blocks non-EN language tags while allowing EN and untagged sources", () => {
  assert.equal(hasNonEnglishSourceTag("PANews (ZH)"), true);
  assert.equal(hasNonEnglishSourceTag("CoinPost (JA)"), true);
  assert.equal(hasNonEnglishSourceTag("CryptoNews (AR)"), true);
  assert.equal(hasNonEnglishSourceTag("TokenPost (ko)"), true);
  assert.equal(hasNonEnglishSourceTag("Cointelegraph (ES)"), true);

  assert.equal(hasNonEnglishSourceTag("PANews (EN)"), false);
  assert.equal(hasNonEnglishSourceTag("Bitcoin Sistemi (EN)"), false);
  assert.equal(hasNonEnglishSourceTag("CryptoPotato"), false);
  assert.equal(hasNonEnglishSourceTag("Coindoo"), false);
});

test("isEnglishHeadline blocks Arabic, Chinese, Japanese, Korean, Cyrillic, Hebrew, Thai, and accented non-English titles", () => {
  const nonEnglishTitles = [
    "بيتكوين يتجاوز 100 ألف دولار وسط إقبال مؤسسي قياسي",
    "比特币突破十万美元大关，机构资金持续流入",
    "比特幣價格創歷史新高，ETF單日淨流入破紀錄",
    "ビットコインが急騰、機関投資家の買いが加速",
    "아하토큰(AHT) 거래 유의 종목 지정 안내",
    "Биткоин обновил максимум на фоне роста притока в ETF",
    "ביטקוין מזנק לשיא חדש בעקבות ביקוש מוסדי",
    "บิตคอยน์พุ่งทะลุแนวต้านสำคัญรับแรงซื้อกองทุน",
    "Análisis del precio de Bitcoin: qué esperar esta semana",
    "Türkiye kripto para düzenlemesi için yeni adım attı",
  ];

  for (const title of nonEnglishTitles) {
    assert.equal(isEnglishHeadline(title), false, `Expected blocked headline: ${title}`);
  }
});

test("isEnglishHeadline and shouldIncludeNewsArticle keep valid English headlines even with non-ASCII author names", () => {
  const validArticles = [
    {
      title: "Bitcoin’s $36K Risk: What Bitfinex Is Watching — Market Update",
      url: "https://coindoo.com/bitcoins-36k-risk-what-bitfinex-is-watching/",
      sourceName: "Coindoo",
      author: "Kosta Gushterov",
    },
    {
      title: "Bitmine Reaches 5% of Ethereum Supply, Acquires 8,623 More ETH in a Week",
      url: "https://en.bitcoinsistemi.com/bitmine-reaches-5-of-ethereum-supply/",
      sourceName: "Bitcoin Sistemi (EN)",
      author: "Utku Yanık",
    },
    {
      title: "Solana DeFi TVL Climbs 14% as On-Chain FX Spreads Tighten vs ₦ & $",
      url: "https://crypto.news/solana-defi-tvl-climbs/",
      sourceName: "Crypto.news",
      author: "İlayda Peker",
    },
  ];

  for (const art of validArticles) {
    assert.equal(isEnglishHeadline(art.title), true);
    assert.equal(shouldIncludeNewsArticle(art), true);
  }
});

test("filterCleanEnglishNews strips blocked/non-English items, deduplicates, and respects limit", () => {
  const input = [
    {
      title: "Bitcoin Surges as ETF Volume Hits New Weekly High",
      url: "https://coindoo.com/bitcoin-surges/",
      sourceName: "Coindoo",
      author: "Jane Doe",
    },
    {
      title: "아하토큰(AHT) 거래 유의 종목 지정 안내",
      url: "https://upbit.com/service_center/notice?id=6871",
      sourceName: "Tree News",
      author: "upbit",
    },
    {
      title: "BLOOMBERG: Bitcoin Traders Remain on Edge After Rout",
      url: "https://www.bloomberg.com/news/newsletters/2026-12-08/bitcoin",
      sourceName: "Tree News",
      author: "bloomberg",
    },
    {
      title: "بيتكوين يتجاوز 100 ألف دولار اليوم",
      url: "https://arabic.crypto.com/btc",
      sourceName: "Arabic Crypto",
      author: "Ali",
    },
    {
      title: "比特幣價格突破關鍵阻力位",
      url: "https://www.panewslab.com/zh/articles/123",
      sourceName: "PANews (ZH)",
      author: null,
    },
    {
      // Duplicate URL with trailing slash removed
      title: "Bitcoin Surges as ETF Volume Hits New Weekly High (Updated)",
      url: "https://coindoo.com/bitcoin-surges",
      sourceName: "Coindoo",
      author: "Jane Doe",
    },
    {
      title: "Ethereum Privacy Upgrade Targets June Rollout",
      url: "https://crypto.news/ethereum-privacy-upgrade/",
      sourceName: "Crypto.news",
      author: "Olivia Stephanie",
    },
    {
      title: "Solana Staking Yield Compresses as Validator Demand Rises",
      url: "https://cryptopotato.com/solana-staking-yield/",
      sourceName: "CryptoPotato",
      author: "Dimitar Dzhondzhorov",
    },
  ];

  const filtered = filterCleanEnglishNews(input, 2);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].title, "Bitcoin Surges as ETF Volume Hits New Weekly High");
  assert.equal(filtered[1].title, "Ethereum Privacy Upgrade Targets June Rollout");
});
