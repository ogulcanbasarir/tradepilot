// Ürün araması: /api/products?q=olive&sector=food
import { NextResponse } from "next/server";
import { searchCatalog } from "@/lib/catalog";
import { SECTORS, type Sector } from "@/lib/products";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, 80);
  const sector = params.get("sector") ?? "";
  try {
    return NextResponse.json(await searchCatalog(q, Object.hasOwn(SECTORS, sector) ? (sector as Sector) : ""));
  } catch (error) {
    console.error("Ürün listesi hatası:", error);
    return NextResponse.json({ error: "source" }, { status: 502 });
  }
}
