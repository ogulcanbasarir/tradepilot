// Ekranın kullandığı API çıktısı, kaynaklar ortak yapıya alınmadan önceki haliyle birebir aynı kalmalıdır.
// Referans dosyası Tur 2'nin koduyla (10d54a6) üretildi. Çıktı bilerek değiştirilirse GOLDEN=yaz ile yenilenir.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, test } from "node:test";
import { GET } from "../app/api/market/route";
import { network } from "./fixtures";

const real = globalThis.fetch;
after(() => { globalThis.fetch = real; });

test("API çıktısı referansla birebir aynı: DE ve GB, satış ve alım", async () => {
  const file = new URL("./golden/market.json", import.meta.url);
  const now: Record<string, unknown> = {};
  for (const country of ["DE", "GB"]) for (const mode of ["sell", "buy"]) {
    network();
    const res = await GET(new Request(`http://localhost/api/market?hs=030284&country=${country}&mode=${mode}`));
    // Sonradan eklenen "exports" ve "completeness" ayrı sınanır (tests/exports.test.ts, tests/integrity.test.ts); geri kalan her şey aynı kalmalıdır.
    const { exports, completeness, ...body } = JSON.parse(await res.text());
    assert.equal(exports !== undefined, mode === "sell");
    assert.equal(completeness.quantity.status, "complete");
    now[`${country}-${mode}`] = { status: res.status, body: JSON.stringify(body) };
  }
  if (process.env.GOLDEN === "yaz") writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`);
  assert.deepEqual(now, JSON.parse(readFileSync(file, "utf8")));
});
