# Türk Gümrük Tarife Cetveli'nin Excel dosyalarından data/tariff-tr.json üretir.
# Yılda bir, yeni cetvel yayımlanınca çalıştırılır:  python tools/tarife.py <açılmış klasör> <tarih> <çıktı>
# Gerekli: Python ve xlrd. Sitenin çalışması için gerekmez.
import collections, glob, json, os, re, sys
import xlrd

folder, date, out = sys.argv[1:4]
squash = lambda s: re.sub(r"\s+", " ", s).strip()

def tidy(s):
    s = squash(s)
    s = re.sub(r"(?<=[a-zçğıöşü])I+", lambda m: "l" * len(m.group()), s)  # dizgi hatası: "taşıtIarda"
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"\s+([),;:])", r"\1", s)
    s = re.sub(r"([,;])(?=[^\W\d_])", r"\1 ", s)      # "At,eşek" -> "At, eşek", "0,5" değişmez
    s = re.sub(r"(?<=\w)\(", " (", s)
    s = re.sub(r"\)(?=[\w(])", ") ", s)
    return s.rstrip(" :;")

def join(a, b):
    # Satır sonunda tireyle bölünmüş kelimeler birleştirilir: "müstah- zarlar" -> "müstahzarlar"
    if re.search(r"[^\W\d_]\s?-$", a) and re.match(r"[a-zçğıöşü]", b):
        a = re.sub(r"\s?-$", "", a)
        # Cetvel bazen yarım kelimeyi alt satırda baştan yazar: "türev- türevleri" -> "türevleri"
        stub = a.split()[-1]
        return a[: -len(stub)] + b if len(stub) > 3 and b.startswith(stub) else a + b
    return a + " " + b

entries = []
for path in sorted(glob.glob(os.path.join(folder, "**", "* fasıl *.xls"), recursive=True)):
    # Bazı dosyaların ikinci sayfasında eski yılların cetveli duruyor. Yalnızca ilk sayfa günceldir.
    sheet = xlrd.open_workbook(path).sheet_by_index(0)
    fresh = True
    for r in range(sheet.nrows):
        row = sheet.row_values(r) + ["", ""]
        raw, text = row[0], str(row[1])
        digits = "" if isinstance(raw, float) else re.sub(r"[.\s]", "", str(raw))
        code = digits if re.fullmatch(r"\d{4}|\d{6}|\d{8}|\d{10}|\d{12}", digits) else None
        if not text.strip() or isinstance(raw, float) or (digits and not code and re.search(r"[A-Za-z\[(]|^\d$", digits)):
            continue
        if not digits and text == text.upper() and len(re.findall(r"[A-ZÇĞİÖŞÜ]{4,}", text)) > 1:
            continue  # bölüm başlığı: "II. DÖKÜNTÜ, KALINTI VE HURDALAR"
        dashes = re.match(r"^\s*((?:[-–—]\s*)+)(.*)$", text, re.S)
        level = len(re.findall(r"[-–—]", dashes.group(1))) if dashes else 0
        body = squash(dashes.group(2) if dashes else text)
        # "-dondurucular" gibi küçük harfle süren satır, yeni madde değil önceki satırın devamıdır.
        if not code and entries and not fresh and (not dashes or (re.match(r"[a-zçğıöşü]", body) and not entries[-1]["text"].endswith(":"))):
            entries[-1]["text"] = join(entries[-1]["text"], squash(text))
        elif code or dashes:
            entries.append({"code": code, "level": level, "text": body})
            fresh = False

headings, codes, stack, problems = {}, {}, [], []
for e in entries:
    code = e["code"]
    if e["level"] == 0:
        stack = []
    stack = [s for s in stack if s[0] < e["level"]] + [(e["level"], tidy(e["text"]))]
    if not code:
        continue
    if len(code) == 4:
        headings[code] = tidy(e["text"])
    elif len(code) >= 6 and code[:2] != "99":
        hs = code[:6]
        # HS kuralı: xxxx.00 pozisyonun kendisi, xxxx.x0 tek çizgi, diğerleri iki çizgi
        depth = 0 if hs.endswith("00") else 1 if hs.endswith("0") else 2
        way = [t for lvl, t in stack if lvl <= depth]
        if hs not in codes:
            if len(way) != depth + 1:
                problems.append((hs, depth, way))
            headings.setdefault(hs[:4], way[0])
            codes[hs] = {"way": way[1:], "leaf": False}
        codes[hs]["leaf"] |= len(code) == 12

codes = {hs: c["way"] for hs, c in codes.items() if c["leaf"]}
json.dump({"date": date, "headings": headings, "codes": codes}, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(codes), "kod,", len(headings), "pozisyon,", len(problems), "sorun")
for p in problems[:60]:
    print(p)
