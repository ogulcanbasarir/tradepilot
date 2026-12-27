# TradePilot

Ürün ve ülke bazında dış ticaret verisi gösteren web uygulaması. AB ülkeleri Eurostat'tan, İngiltere kendi gümrük idaresinden (HMRC), ABD US Census Bureau'dan, 19 ülke de UN Comtrade'den gelir. Cevaplar bir gün saklanır.

## Çalıştırma

Kolay yol: `baslat.bat` dosyasına çift tıkla, sonra tarayıcıda http://localhost:3000 adresini aç.

Komutla: Komut İstemi'nde bu klasördeyken:

```
npm install
npm run dev
```

Sonra tarayıcıda http://localhost:3000 adresini aç. Durdurmak için Komut İstemi'nde Ctrl + C.
`npm install` yalnızca ilk seferde ve yeni paket eklendiğinde gerekir.

## Rusya ayna verisi

Ülke listesinde kendi grubunda duran "Rusya (Ayna veri)" seçilince açılan ekran, Türkiye'nin Rusya'ya bildirdiği ihracatı (Eurostat DS-059341, FOB euro) ve seçili sekiz ülkenin UN Comtrade'e bildirdiği ihracatı (dolar) ayrı tablolarda gösterir. Rusya 48 pazara dahil değildir ve başka ülkelerin sayfasında görünmez. Rusya seçilmeden sorgu gitmez, UN Comtrade'e ürün başına haftada tek istek gider.

## Araştırma ajanı

"Web siteni analiz et" sekmesi altı adımda çalışır (`lib/ai`). Yapay zekâ için `.env.local` dosyasına `GEMINI_API_KEY=` veya `ANTHROPIC_API_KEY=` satırı eklenir ve uygulama yeniden başlatılır. İkisi de varsa metin işlerini Gemini, canlı firma aramasını Claude yapar (arama ücretlidir). Hiçbiri yoksa önizleme modu açılır. Anahtarlar yalnızca sunucuda kalır. Modeller `GEMINI_MODEL` ve `ANTHROPIC_MODEL` ile değiştirilebilir.

- Gemini: site analizi, HS6 önerisi ve e-posta taslağı. Firma araması yapmaz, pilot liste kullanılır; nedeni `lib/ai/gemini.ts` başında yazar. Ücretsiz katmanda Google gönderilen metni kullanabilir. AB, Birleşik Krallık ve İsviçre'deki kullanıcılara açılırken ücretli katman şarttır.
- Claude: bunlara ek olarak web'de firma arar.

Ajan e-posta göndermez ve UN Comtrade verisi kullanmaz.

## Test

Bir değişiklikten sonra `npm test` ile hesapların ve veri kontrollerinin bozulmadığını doğrula. Node.js 22.15 veya üstü gerekir.

## Klasörler

| Dosya | Görevi |
|---|---|
| `lib/products.ts` | Öne çıkan ürünler ve sektörler |
| `lib/catalog.ts` | Bütün HS kodlarında arama |
| `lib/analysis.ts` | Satış ve alım değerlendirmesinin kuralları |
| `lib/summary.ts` | Özet ve değerlendirme cümleleri, yalnızca ekrandaki rakamlardan |
| `lib/tariff.ts` | Tarife cetvelinden Türkçe ad ve "bu kod cetvelde var mı" kontrolü |
| `data/tariff-tr.json` | 2026 Türk Gümrük Tarife Cetveli, 6 haneli kodlar (Karar 10781, Resmî Gazete 30.12.2025) |
| `tools/tarife.py` | Yeni yılın cetvelinden yukarıdaki dosyayı üretir (yılda bir) |
| `lib/market.ts` | Kaynakları birleştirir |
| `lib/providers/sources.ts` | Kaynakların tek kimlik kaydı: ad, adres, veri seti, atıf (`eurostat`, `hmrc`, `us_census`, `un_comtrade`). Türkiye'nin bildirimi de Eurostat'tan gelir |
| `lib/providers/registry.ts` | Sağlayıcı listesi ve hangi ülkenin hangi sağlayıcıdan okunacağı |
| `lib/hmrc.ts` | HMRC kayıtlarını ekran biçimine çevirir; veriyi `lib/providers/hmrc.ts` çeker ve doğrular |
| `lib/providers/` | Kaynakları ortak kayıt biçimine çevirir (`TradeProvider`) ve karşılaştırma kuralı. ABD ekranı bu yapıyı kullanır, AB ve İngiltere eski yolu |
| `lib/providers/census.ts` | ABD verisi (US Census). `.env.local` içinde `CENSUS_API_KEY` ister |
| `lib/providers/comtrade.ts`, `lib/comtrade.ts` | UN Comtrade ülkeleri (liste `lib/countries.ts` içinde, `COMTRADE`). `.env.local` içinde `COMTRADE_API_KEY` ister |
| `lib/detail.ts` | Yıllık kayıtlardan ülke ekranı hesabı (Census ve Comtrade) |
| `lib/providers/eurostatTurkiye.ts` | Türkiye'nin kendi ihracat ve ithalatı (Eurostat DS-059341) |
| `lib/turkiye.ts` | Satış modundaki "Türkiye hangi ülkelere satıyor" tablosunun hesabı |
| `data/buyers-pilot.json`, `lib/buyers.ts` | Satış modundaki örnek firma kartı (pilot, elle hazırlandı: levrek ve bal). Her kayıtta firma türü, ürün, kanıt ve kontrol tarihi vardır; "Importer" yalnızca firmanın kendi sayfası ithalat yaptığını yazıyorsa kullanılır. Yalnızca firma adı ve kamuya açık kaynak; kişi, e-posta ve telefon eklenmez |
| `lib/badges.ts`, `components/SourceBadge.tsx` | Kaynak rozetleri: veri sağlayıcı, web sitesi, rapor veya dizin, çıkarım |
| `lib/monthly.ts` | Aylık eğilim ve mevsimsellik kartı: Türkiye ihracatı (FOB €) ve ABD ithalatı (CIF $) |
| `lib/census.ts` | Census kayıtlarını ABD ekranının biçimine çevirir |
| `data/census-countries.json` | Census ülke kodlarının ISO karşılığı (Schedule C) |
| `app/api/providers/` | Kaynakları canlı deneme adresi, yalnızca geliştirme modunda |
| `lib/http.ts` | Dış kaynaklara giden istekler ve hata türleri |
| `lib/rateLimit.ts` | Ziyaretçi başına istek sınırı |
| `db/migrations/` | Veritabanı şeması. Uygulama henüz veritabanına bağlanmaz |
| `lib/calc.ts` | Bütün hesaplar |
| `lib/hs.ts` | HS kodu, ürün formu ve tanım kontrolleri |
| `tests/` | Otomatik testler |
| `lib/i18n.ts` | Ekrandaki Türkçe ve İngilizce yazılar |
| `lib/countries.ts` | Ülke listesi ve adları |
| `lib/eurostat.ts` | Eurostat kayıtlarını ekran biçimine çevirir; veriyi `lib/providers/eurostat.ts` çeker ve doğrular |
| `app/api/` | Ekranın veri istediği adresler |
| `components/` | Ekranın parçaları |
| `app/globals.css` | Renkler ve görünüm |

## Verinin sınırları

- AB ülkelerinin, İngiltere'nin ve ABD'nin ithalatı vardır. Türkiye'nin yalnızca ihracatı gösterilir, ithalatı ekranda yoktur.
- Birleşik Krallık rakamları sterlin, ABD rakamları dolardır. Euroya çevrilmez, aynı toplama veya sıralamaya girmez.
- Ülkelerin ithalatı (CIF) ve Satış modunda Türkiye'nin ihracatı (FOB) ayrı tablolarda gösterilir. İkisi toplanmaz, ticaret dengesi hesaplanmaz.
- Gelen cevap istenen ürüne ait değilse veya biçimi bozuksa sonuç gösterilmez.
- Eurostat'ta ülke, AB dışından ithalatta menşe ülkesi, AB içi alımda sevk ülkesidir. HMRC'de sevkiyat ülkesi, Census'ta menşe ülkesidir.
- Değerler CIF'tir, FOB ihracat fiyatıyla doğrudan karşılaştırılamaz.
- Ticaret kaydının görülmemesi, bir HS kodunun geçersiz olduğunu göstermez.
- UN Comtrade verisi iç kullanım içindir. BM, izinsiz yeniden yayımlamaya kapatır; uygulama yayına alınmadan önce UNSD izni gerekir.
- Kayıt yoksa ekranda "kayıt yok" yazar, tahmin gösterilmez.
