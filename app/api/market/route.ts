// Ekran, veriyi bu adresten ister: /api/market?hs=030284&country=DE&mode=sell
import { NextResponse } from "next/server";
import { MARKETS } from "@/lib/countries";
import { checkHs } from "@/lib/hs";
import { getMarket } from "@/lib/market";
import { createLimit, tooMany } from "@/lib/rateLimit";
import { tariffOf } from "@/lib/tariff";
import { SourceError, type ErrorKind } from "@/lib/types";

const STATUS: Record<ErrorKind, number> = { noProduct: 404, busy: 503, noKey: 503, format: 502, source: 502 };

const limit = createLimit(60);

export async function GET(request: Request) {
  const refused = tooMany(limit, request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const hs = params.get("hs") ?? "";
  const country = params.get("country") ?? "";
  const mode = params.get("mode") ?? "sell";

  // Dışarıdan gelen bilgi önce kontrol edilir, yanlışsa kaynağa hiç gidilmez.
  const check = checkHs(hs);
  if (check === "format" || !MARKETS.includes(country) || (mode !== "sell" && mode !== "buy")) return NextResponse.json({ error: "badRequest" }, { status: 400 });
  if (check === "unsupported") return NextResponse.json({ error: "unsupported" }, { status: 400 });
  try {
    return NextResponse.json(await getMarket(hs, country, mode));
  } catch (error) {
    if (error instanceof SourceError) {
      if (error.kind !== "noProduct") console.error("Kaynak hatası:", error.message);
      return NextResponse.json({ error: error.kind === "noKey" && error.source === "un_comtrade" ? "noKeyComtrade" : error.kind, tariff: tariffOf(hs) }, { status: STATUS[error.kind] });
    }
    console.error("Beklenmeyen hata:", error);
    return NextResponse.json({ error: "app" }, { status: 500 });
  }
}
