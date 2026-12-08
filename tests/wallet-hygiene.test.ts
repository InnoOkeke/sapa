import assert from "node:assert/strict";
import test from "node:test";
import {
  chunkHygieneTargets,
  extractWalletTokenHintsFromTransactions,
  parseWalletHygieneAccounts,
  type RawParsedTokenAccount,
} from "../src/lib/wallet-hygiene.ts";

const OWNER = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const OTHER_CLOSE_AUTH = "CloseAuth11111111111111111111111111111111111";
const SPENDER_A = "SpenderA111111111111111111111111111111111111";
const SPENDER_B = "SpenderB111111111111111111111111111111111111";

test("parseWalletHygieneAccounts identifies closeable empty accounts, skips unsafe empty accounts, and detects approvals", () => {
  const splAccounts: RawParsedTokenAccount[] = [
    // 1. Safe empty SPL account (closeable)
    {
      pubkey: "EmptySafeSpl111",
      account: {
        lamports: 2039280,
        data: {
          parsed: {
            info: {
              mint: "MintEmpty111",
              owner: OWNER,
              state: "initialized",
              tokenAmount: { amount: "0", decimals: 6, uiAmount: 0 },
            },
          },
        },
      },
    },
    // 2. Non-zero balance SPL account WITH active unlimited delegate
    {
      pubkey: "DelegatedSpl222",
      account: {
        lamports: 2039280,
        data: {
          parsed: {
            info: {
              mint: "MintHeld222",
              owner: OWNER,
              state: "initialized",
              delegate: SPENDER_A,
              delegatedAmount: {
                amount: "18446744073709551615",
                decimals: 6,
                uiAmount: 18446744073709.55,
              },
              tokenAmount: { amount: "50000000", decimals: 6, uiAmount: 50 },
            },
          },
        },
      },
    },
    // 3. Frozen empty account -> must NOT be closeable; must count as skipped
    {
      pubkey: "FrozenEmptySpl333",
      account: {
        lamports: 2039280,
        data: {
          parsed: {
            info: {
              mint: "MintFrozen333",
              owner: OWNER,
              state: "frozen",
              delegate: SPENDER_B,
              delegatedAmount: { amount: "1000000", decimals: 6, uiAmount: 1 },
              tokenAmount: { amount: "0", decimals: 6, uiAmount: 0 },
            },
          },
        },
      },
    },
    // 4. Empty account with external closeAuthority -> skipped
    {
      pubkey: "ExternalCloseAuth444",
      account: {
        lamports: 2039280,
        data: {
          parsed: {
            info: {
              mint: "MintExt444",
              owner: OWNER,
              state: "initialized",
              closeAuthority: OTHER_CLOSE_AUTH,
              tokenAmount: { amount: "0", decimals: 6, uiAmount: 0 },
            },
          },
        },
      },
    },
  ];

  const token2022Accounts: RawParsedTokenAccount[] = [
    // 5. Token-2022 empty account with 0 withheld fee -> closeable
    {
      pubkey: "EmptySafeT22555",
      account: {
        lamports: 2157600,
        data: {
          parsed: {
            info: {
              mint: "MintT22Safe555",
              owner: OWNER,
              state: "initialized",
              tokenAmount: { amount: "0", decimals: 8, uiAmount: 0 },
              extensions: [
                { extension: "transferFeeAmount", state: { withheldAmount: "0" } },
              ],
            },
          },
        },
      },
    },
    // 6. Token-2022 empty account with withheld fees -> skipped
    {
      pubkey: "WithheldFeeT22666",
      account: {
        lamports: 2157600,
        data: {
          parsed: {
            info: {
              mint: "MintT22Withheld666",
              owner: OWNER,
              state: "initialized",
              tokenAmount: { amount: "0", decimals: 8, uiAmount: 0 },
              extensions: [
                { extension: "transferFeeAmount", state: { withheldAmount: "4200" } },
              ],
            },
          },
        },
      },
    },
  ];

  const summary = parseWalletHygieneAccounts({
    splAccounts,
    token2022Accounts,
    metadataByMint: {
      MintHeld222: { symbol: "JUP", name: "Jupiter" },
      MintT22Safe555: { symbol: "NVDAX", name: "NVIDIA xStock" },
    },
  });

  assert.equal(summary.closeableAccounts.length, 2);
  assert.equal(summary.closeableAccounts[0].tokenAccount, "EmptySafeT22555");
  assert.equal(summary.closeableAccounts[0].program, "token-2022");
  assert.equal(summary.closeableAccounts[0].symbol, "NVDAX");
  assert.equal(summary.closeableAccounts[1].tokenAccount, "EmptySafeSpl111");
  assert.equal(summary.closeableAccounts[1].program, "spl-token");

  assert.equal(summary.totalReclaimableLamports, 2039280 + 2157600);
  assert.equal(summary.skippedUncloseableEmptyCount, 3);

  assert.equal(summary.activeApprovalCount, 2);
  assert.equal(summary.approvals[0].tokenAccount, "DelegatedSpl222");
  assert.equal(summary.approvals[0].isUnlimited, true);
  assert.equal(summary.approvals[0].canRevoke, true);
  assert.equal(summary.approvals[0].symbol, "JUP");
  assert.equal(summary.approvals[1].tokenAccount, "FrozenEmptySpl333");
  assert.equal(summary.approvals[1].canRevoke, false);
});

test("chunkHygieneTargets splits arrays into bounded instruction batches", () => {
  const items = Array.from({ length: 25 }, (_, i) => i + 1);
  const batches = chunkHygieneTargets(items, 12);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 12);
  assert.equal(batches[1].length, 12);
  assert.equal(batches[2].length, 1);
});

test("extractWalletTokenHintsFromTransactions extracts owner-filtered mints and ATA pubkeys", () => {
  const txList = [
    {
      transaction: {
        message: {
          accountKeys: [
            { pubkey: OWNER },
            "AtaEmpty11111111111111111111111111111111111",
            { pubkey: "AtaOtherOwner222222222222222222222222222222" },
          ],
        },
      },
      meta: {
        preTokenBalances: [
          {
            accountIndex: 1,
            mint: "MintDiscovered1111111111111111111111111111",
            owner: OWNER,
          },
          {
            accountIndex: 2,
            mint: "MintIgnoredOtherOwner222222222222222222222",
            owner: OTHER_CLOSE_AUTH,
          },
        ],
        postTokenBalances: [],
      },
    },
  ];

  const hints = extractWalletTokenHintsFromTransactions(OWNER, txList);
  assert.deepEqual(hints.mints, ["MintDiscovered1111111111111111111111111111"]);
  assert.deepEqual(hints.tokenAccounts, ["AtaEmpty11111111111111111111111111111111111"]);
});
