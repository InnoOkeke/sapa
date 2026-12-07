const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;

/**
 * Encode raw signature bytes as a standard Base58 Solana signature string.
 */
export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      const x = digits[j] * 256 + carry;
      digits[j] = x % 58;
      carry = Math.floor(x / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    out += "1";
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

/**
 * Normalize either a Base58 signature or a 64-byte Base64 signature (returned by MWA)
 * into a canonical Base58 Solana transaction signature.
 */
export function normalizeSolanaSignature(sig: string): string {
  const clean = sig.trim();
  if (BASE58_SIG_RE.test(clean)) return clean;
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    if (bytes.length === 64) {
      return encodeBase58(bytes);
    }
  } catch {
    // Ignore decode failure and return trimmed input
  }
  return clean;
}
