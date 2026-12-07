export type ClientEventKind = "wallet_error" | "swap_error" | "confirm_timeout";

/**
 * Best-effort fire-and-forget client telemetry helper for diagnosing wallet and swap failures.
 */
export function reportClientEvent(params: {
  kind: ClientEventKind;
  code?: string | null;
  message: string;
  walletName?: string | null;
  walletAddress?: string | null;
  path?: string | null;
}): void {
  if (typeof window === "undefined") return;
  try {
    const path =
      params.path ?? `${window.location.pathname}${window.location.search}`.slice(0, 200);
    void fetch("/api/telemetry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        kind: params.kind,
        code: params.code?.slice(0, 64) || null,
        message: params.message.slice(0, 400),
        walletName: params.walletName?.slice(0, 64) || null,
        walletAddress: params.walletAddress?.slice(0, 64) || null,
        path,
      }),
    }).catch(() => {});
  } catch {
    // Never throw from telemetry
  }
}
