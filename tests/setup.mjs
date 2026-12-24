// Testlerin TypeScript dosyalarını ek paket olmadan açabilmesi için küçük bir köprü.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.includes("/node_modules/")) return next(name, context);
    let target = name.startsWith("@/") ? pathToFileURL(path.join(root, name.slice(2))).href : name;
    if ((name.startsWith("@/") || name.startsWith(".")) && !/\.\w+$/.test(name)) target += ".ts";
    if (name === "next/server") target = "next/server.js"; // Next.js bu eki kendisi tamamlar, Node tamamlamaz
    return next(target, context);
  },
  load(url, context, next) {
    if (url.endsWith(".json")) return { format: "module", shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(url), "utf8")}` };
    return next(url, context);
  },
});
