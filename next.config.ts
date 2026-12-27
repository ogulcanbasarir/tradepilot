import type { NextConfig } from "next";

// Temel güvenlik başlıkları, bütün sayfa ve API cevaplarına eklenir.
const HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" }, // başka site bu sayfayı çerçeve içinde açamaz
  // Kullanılmayan cihaz izinleri kapalı. Panoya kopyalama ve yazdırma bundan etkilenmez.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const config: NextConfig = {
  // Projenin kök klasörü burası. Üst klasörlerdeki başka projelerle karışmasın diye yazılır.
  turbopack: { root: __dirname },
  headers: async () => [{ source: "/:path*", headers: HEADERS }],
};

export default config;
