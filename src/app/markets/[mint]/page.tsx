import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { AssetDetailClient } from "@/components/markets/AssetDetailClient";

export default async function AssetDetailPage({
  params,
}: {
  params: Promise<{ mint: string }>;
}) {
  const { mint } = await params;

  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="space-y-4">
            <div className="h-10 w-44 animate-pulse rounded-full bg-[#EAE2D3]" />
            <div className="sapa-card h-72 animate-pulse" />
          </div>
        </AppShell>
      }
    >
      <AssetDetailClient mint={mint} />
    </Suspense>
  );
}
