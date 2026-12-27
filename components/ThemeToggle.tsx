"use client";
// Açık ve koyu tema düğmesi. Seçim yapılmadıysa cihazın ayarı geçerlidir; ilk boyamadan önce app/layout.tsx uygular.
import { useEffect, useState } from "react";
import type { Text } from "@/lib/i18n";

export default function ThemeToggle({ t }: { t: Text }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const device = window.matchMedia("(prefers-color-scheme: dark)");
    const read = () => setDark((document.documentElement.dataset.theme ?? (device.matches ? "dark" : "light")) === "dark");
    read();
    device.addEventListener("change", read);
    return () => device.removeEventListener("change", read);
  }, []);
  const toggle = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    try { localStorage.setItem("tradepilot-theme", next); } catch {}
  };
  return (
    <button className="theme" onClick={toggle} aria-label={dark ? t.themeLight : t.themeDark} title={dark ? t.themeLight : t.themeDark}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark
          ? <><circle cx="9" cy="9" r="3.2" /><path d="M9 1.8v1.4M9 14.8v1.4M1.8 9h1.4M14.8 9h1.4M3.9 3.9l1 1M13.1 13.1l1 1M3.9 14.1l1-1M13.1 4.9l1-1" /></>
          : <path d="M15 10.8A6.4 6.4 0 0 1 7.2 3 6.4 6.4 0 1 0 15 10.8Z" />}
      </svg>
    </button>
  );
}
