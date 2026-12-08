import handler, {
  BucketCachePurge,
  DOQueueHandler,
  DOShardedTagCache,
} from "./.open-next/worker.js";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache };

export default {
  async fetch(request, env, ctx) {
    if (request.headers.has("x-sapa-cron-internal") || request.headers.has("x-sapa-app-url")) {
      const headers = new Headers(request.headers);
      headers.delete("x-sapa-cron-internal");
      headers.delete("x-sapa-app-url");
      const sanitized = new Request(request, { headers });
      return handler.fetch(sanitized, env, ctx);
    }
    return handler.fetch(request, env, ctx);
  },

  async scheduled(controller, env, ctx) {
    const baseUrl = (
      env.NEXT_PUBLIC_APP_URL || "https://sapa.inno-okeke.workers.dev"
    ).replace(/\/$/, "");
    const headers = new Headers({
      "x-sapa-cron-internal": "1",
      "x-sapa-app-url": baseUrl,
    });
    if (env.CRON_SECRET) {
      headers.set("authorization", `Bearer ${env.CRON_SECRET}`);
    }
    const internalReq = new Request(`${baseUrl}/api/cron/alerts`, {
      method: "POST",
      headers,
    });
    ctx.waitUntil(
      handler
        .fetch(internalReq, env, ctx)
        .then(async (res) => {
          const text = await res.text().catch(() => "");
          console.log(
            `[sapa-cron] ${controller.cron} -> ${res.status} ${text.slice(0, 200)}`
          );
        })
        .catch((err) => {
          console.error("[sapa-cron] alert evaluation failed:", err);
        })
    );
  },
};
