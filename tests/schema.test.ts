// Veritabanı şemasındaki kararların sonradan yanlışlıkla bozulmasını önler. Veritabanı gerekmez.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sql = readFileSync(new URL("../db/migrations/0001_init.sql", import.meta.url), "utf8");
const key = sql.match(/constraint trade_records_key unique\s*\(([^)]*)\)/)![1].split(",").map((c) => c.trim());
const table = sql.slice(sql.indexOf("create table trade_records"), sql.indexOf("create index trade_by_reporter"));
const columns = [...table.matchAll(/^ {2}([a-z0-9_]+) +(?:bigint|text|smallint|char|date|numeric|integer|timestamptz|jsonb)/gm)].map((m) => m[1]);
const update = sql.match(/do update set([\s\S]*?)where \(/)![1];

test("cetvel yılı anahtarda yok, kayıt güncellenince o da güncelleniyor", () => {
  assert.equal(key.includes("product_version"), false);
  assert.match(update, /product_version = excluded\.product_version/);
});

test("anahtarda olmayan bütün sütunlar güncelleniyor", () => {
  assert.ok(columns.length > 25);
  const rest = columns.filter((c) => c !== "id" && !key.includes(c));
  assert.deepEqual(rest.filter((c) => !new RegExp(`\\b${c} = `).test(update)), []);
});

test("senkronizasyon indeksi var", () => {
  assert.match(sql, /^create index \w+ on trade_records \(sync_job_id\);/m);
});
