// Ortak kaynak yapısını canlı denemek için. Yalnızca geliştirme modunda çalışır, yayında 404 döner. Ekran bu adresi kullanmaz.
// Örnek: /api/providers?source=us_census&hs=030384&reporter=US&freq=A&from=2025-01-01&to=2025-01-01
import { NextResponse } from "next/server";
import { censusProvider } from "@/lib/providers/census";
import { comtradeProvider } from "@/lib/providers/comtrade";
import { eurostatProvider } from "@/lib/providers/eurostat";
import { turkiyeProvider } from "@/lib/providers/eurostatTurkiye";
import { hmrcProvider } from "@/lib/providers/hmrc";
import type { TradeQuery } from "@/lib/providers/types";
import { SourceError } from "@/lib/types";

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const p = new URL(request.url).searchParams;
  const provider = [eurostatProvider, turkiyeProvider, hmrcProvider, censusProvider, comtradeProvider].find((x) => x.key === p.get("source"));
  const query: TradeQuery = {
    hs6: p.get("hs") ?? "", reporters: [p.get("reporter") ?? ""], partners: p.get("partner") ? [p.get("partner")!] : "all",
    flow: p.get("flow") === "export" ? "export" : "import", freq: p.get("freq") === "M" ? "M" : "A", from: p.get("from") ?? "", to: p.get("to") ?? "",
  };
  if (!provider?.covers(query)) return NextResponse.json({ error: "badRequest" }, { status: 400 });
  try {
    return NextResponse.json(await provider.fetch(query));
  } catch (error) {
    console.error("Kaynak denemesi:", error instanceof Error ? error.message : "bilinmeyen hata");
    return NextResponse.json({ error: error instanceof SourceError ? error.message : "app" }, { status: 502 });
  }
}
