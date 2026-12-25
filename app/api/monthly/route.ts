// Aylık kart veriyi buradan ister: /api/monthly?hs=030384&source=turkiye
import { NextResponse } from "next/server";
import { checkHs } from "@/lib/hs";
import { getMonthly } from "@/lib/monthly";
import { createLimit, tooMany } from "@/lib/rateLimit";
import { SourceError } from "@/lib/types";

const limit = createLimit(60);

export async function GET(request: Request) {
  const refused = tooMany(limit, request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const hs = params.get("hs") ?? "", source = params.get("source");
  if (checkHs(hs) !== "ok" || (source !== "turkiye" && source !== "census")) return NextResponse.json({ error: "badRequest" }, { status: 400 });
  try {
    return NextResponse.json(await getMonthly(hs, source));
  } catch (error) {
    console.error("Aylık veri hatası:", error instanceof Error ? error.message : "bilinmeyen hata");
    return NextResponse.json({ error: error instanceof SourceError ? error.kind : "app" }, { status: 502 });
  }
}
