-- TradePilot veritabanı şeması. Uygulama henüz veritabanına bağlanmaz.
-- Kural: bilinmeyen rakam NULL yazılır, hiçbir zaman 0 yazılmaz.
begin;

create table data_sources (
  id              text primary key,                 -- 'eurostat_comext', 'uk_hmrc', 'tr_tuik', 'us_census'
  name            text not null,
  region          text not null,
  access_method   text not null check (access_method in ('api','file_import')),
  update_frequency text not null check (update_frequency in ('monthly','yearly','irregular')),
  license_note    text not null,
  attribution     text not null,                    -- ekranda yazılması gereken kaynak metni
  status          text not null default 'planned' check (status in ('planned','active','paused','error')),
  last_success_at timestamptz
);

create table countries (
  code         text primary key,                    -- ISO alpha-2; ülke olmayanlarda 'WORLD', 'EU27_2020', 'QV'
  kind         text not null default 'country' check (kind in ('country','aggregate','unspecified')),
  iso2         char(2) unique,
  iso3         char(3) unique,
  name_tr      text not null,
  name_en      text not null,
  region       text,
  source_codes jsonb not null default '{}',         -- {"us_census": "...", "tr_tuik": "..."}
  check (kind <> 'country' or iso2 is not null)
);

create table product_classifications (
  system         text not null check (system in ('HS','CN','GTIP','HTS','SCHEDULE_B')),
  version        smallint not null check (version between 1988 and 2100),   -- cetvelin yılı
  code           text not null check (code ~ '^[0-9]{2,12}$'),              -- noktasız, baştaki sıfır korunur
  description_tr text,
  description_en text,
  hs6_code       char(6) check (hs6_code ~ '^[0-9]{6}$'),
  hs_edition     smallint,                          -- hs6_code hangi HS baskısına ait: 2017, 2022 ...
  mapping_status text not null check (mapping_status in ('exact','ambiguous','unmapped')),
  primary key (system, version, code),
  check ((mapping_status = 'exact') = (hs6_code is not null and hs_edition is not null))
);
create index on product_classifications (hs6_code, hs_edition);

create table sync_jobs (
  id            bigint generated always as identity primary key,
  source_id     text not null references data_sources,
  status        text not null default 'running' check (status in ('running','success','partial','failed')),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  rows_fetched  integer not null default 0,
  rows_inserted integer not null default 0,
  rows_updated  integer not null default 0,
  error_message text,
  coverage      jsonb not null default '{}',        -- {"hs6":["030384"],"from":"2018-01","to":"2025-12"}
  check ((status = 'running') = (finished_at is null))
);

-- Bir kaynak için aynı anda tek iş çalışır. Yarıda çöken iş kendiliğinden kapanmaz: 'running' kalır ve
-- yeni işi engeller. Bu yüzden her senkronizasyon, yeni iş açmadan önce şu temizliği çalıştırmalıdır:
--
--   update sync_jobs
--      set status = 'failed', finished_at = now(), error_message = 'Zaman aşımı: iş yarıda kaldı'
--    where source_id = $1 and status = 'running' and started_at < now() - interval '2 hours';
--
-- Süre, en uzun normal işten uzun olmalıdır. İş de her yazma adımında kendi kaydının hâlâ 'running'
-- olduğunu kontrol etmeli, değilse durmalıdır; yoksa kapatılmış bir iş yazmaya devam edebilir.
create unique index one_running_job on sync_jobs (source_id) where status = 'running';

create table trade_records (
  id               bigint generated always as identity primary key,
  source_id        text not null references data_sources,
  reporter_code    text not null references countries,
  partner_code     text not null references countries,
  partner_basis    text not null check (partner_basis in ('origin','consignment','dispatch','destination','unknown')),
  product_system   text not null,
  product_version  smallint not null,
  product_code     text not null,
  hs6_code         char(6),                         -- eşleşme kesin değilse NULL
  hs_edition       smallint,
  flow             text not null check (flow in ('import','export')),
  flow_detail      text not null default 'total'
                   check (flow_detail in ('total','general_imports','imports_for_consumption','domestic_exports','re_exports')),
  trade_system     text not null default 'unknown' check (trade_system in ('general','special','unknown')),
  freq             char(1) not null check (freq in ('A','M')),
  period_start     date not null,
  valuation        text not null check (valuation in ('FOB','CIF','FAS','CUSTOMS','OTHER','UNKNOWN')),
  currency         char(3) not null,
  value            numeric(20,2) check (value >= 0),
  net_weight_kg    numeric(20,3) check (net_weight_kg >= 0),
  gross_weight_kg  numeric(20,3) check (gross_weight_kg >= 0),
  quantity         numeric(20,3) check (quantity >= 0),
  quantity_unit    text,
  missing_reason   text check (missing_reason in ('suppressed','not_reported','not_available')),
  data_status      text not null default 'unknown' check (data_status in ('provisional','final','unknown')),
  revision         integer not null default 0,
  source_updated_at timestamptz,
  fetched_at       timestamptz not null default now(),
  sync_job_id      bigint references sync_jobs,
  raw              jsonb not null default '{}',
  foreign key (product_system, product_version, product_code) references product_classifications (system, version, code),
  check (extract(day from period_start) = 1 and (freq = 'M' or extract(month from period_start) = 1)),
  check (flow_detail = 'total' or (flow = 'import') = (flow_detail in ('general_imports','imports_for_consumption'))),
  check ((quantity is null) or (quantity_unit is not null)),
  check (value is not null or missing_reason is not null),     -- boş değer nedensiz bırakılamaz
  -- product_version (cetvel yılı) bilerek anahtarda yoktur. Olsaydı aynı ürünün aynı dönemi, cetvel yılı
  -- değişince ikinci satır olarak eklenir ve ticaret iki kez sayılırdı. Yeni sürüm eski satırı günceller.
  constraint trade_records_key unique (source_id, reporter_code, partner_code, partner_basis, product_system, product_code,
    flow, flow_detail, trade_system, valuation, currency, freq, period_start)
);
create index trade_by_reporter on trade_records (hs6_code, reporter_code, flow, freq, period_start);
create index trade_by_partner  on trade_records (hs6_code, partner_code, flow, freq, period_start);

-- Hatalı bir senkronizasyonun yazdığı satırları bulmak ve silmek için. Satır, onu en son değiştiren işe aittir.
-- Dikkat: silmek eski değeri geri getirmez. Silinen dönem ve ürünler kaynaktan yeniden çekilmelidir.
create index trade_by_job on trade_records (sync_job_id);

-- Kayıt ekleme kuralı. Kayıt yoksa eklenir, içeriği değiştiyse güncellenir, aynıysa dokunulmaz.
-- Yeni product_version önce product_classifications tablosuna eklenmiş olmalıdır.
--
--   insert into trade_records as t (...) values (...)
--   on conflict on constraint trade_records_key do update set
--     product_version = excluded.product_version, hs6_code = excluded.hs6_code, hs_edition = excluded.hs_edition,
--     value = excluded.value, net_weight_kg = excluded.net_weight_kg, gross_weight_kg = excluded.gross_weight_kg,
--     quantity = excluded.quantity, quantity_unit = excluded.quantity_unit, missing_reason = excluded.missing_reason,
--     data_status = excluded.data_status, source_updated_at = excluded.source_updated_at,
--     fetched_at = excluded.fetched_at, sync_job_id = excluded.sync_job_id, raw = excluded.raw,
--     revision = t.revision + 1
--   where (t.product_version, t.hs6_code, t.hs_edition, t.value, t.net_weight_kg, t.gross_weight_kg,
--          t.quantity, t.quantity_unit, t.missing_reason, t.data_status)
--     is distinct from
--         (excluded.product_version, excluded.hs6_code, excluded.hs_edition, excluded.value, excluded.net_weight_kg,
--          excluded.gross_weight_kg, excluded.quantity, excluded.quantity_unit, excluded.missing_reason, excluded.data_status);

-- Politika eklenmediği için tarayıcıdaki anahtar bu tablolara erişemez, yalnızca sunucu erişir.
alter table data_sources            enable row level security;
alter table countries               enable row level security;
alter table product_classifications enable row level security;
alter table trade_records           enable row level security;
alter table sync_jobs               enable row level security;

commit;
