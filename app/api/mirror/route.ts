// Rusya ayna verisi kartı veriyi buradan ister: /api/mirror?hs=030284
import { NextResponse } from "next/server";
import { checkHs } from "@/lib/hs";
import { getMirror } from "@/lib/mirror";
import { createLimit, tooMany } from "@/lib/rateLimit";

const limit = createLimit(20);

export async function GET(request: Request) {
  const refused = tooMany(limit, request);
  if (refused) return refused;
  const hs = new URL(request.url).searchParams.get("hs") ?? "";
  if (checkHs(hs) !== "ok") return NextResponse.json({ error: "badRequest" }, { status: 400 });
  try {
    return NextResponse.json(await getMirror(hs));
  } catch (error) {
    console.error("Ayna veri hatası:", error instanceof Error ? error.message : "bilinmeyen hata");
    return NextResponse.json({ error: "app" }, { status: 500 });
  }
}
