// Küçük kaynak rozeti. label verilmezse rozetin genel adı yazar ("Web sitesi", "Çıkarım"...).
import type { SourceKind } from "@/lib/badges";
import type { Text } from "@/lib/i18n";

export default function SourceBadge({ t, kind, label }: { t: Text; kind: SourceKind; label?: string }) {
  const { name, about } = t.badge[kind];
  return (
    <span className={`src src-${kind}`} title={about}>
      {label && kind === "provider" ? <><span className="sr-only">{name}: </span>{label}</> : label ? `${name} · ${label}` : name}
    </span>
  );
}
