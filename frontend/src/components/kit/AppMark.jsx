import React from "react";
import orkavaultSvg from "../../assets/brand/orkavault.svg";
import orkaosSvg from "../../assets/brand/orkaos.svg";
import orcaPng from "../../assets/brand/orca.png";

/*
 * App mark (COMPONENTS 3 + V2.3 marks). The DS draws marks as CSS
 * backgrounds from orka-v2-brand.css, which we don't vendor; we render the
 * self-hosted files from assets/brand/ instead (no third-party requests).
 *  app: "orkavault" (our app icon) | "orkaos" | "orca"
 *  size: "sm" 16 · default 20 · "md" 24 · "lg" 32 · "xl" 44 · "brand" 34
 */
const SRC = { orkavault: orkavaultSvg, orkaos: orkaosSvg, orca: orcaPng };
const NAME = { orkavault: "OrkaVault", orkaos: "OrkaOS", orca: "OrkaOS" };

export default function AppMark({ app = "orkavault", size, label, className = "" }) {
  return (
    <img
      src={SRC[app] || SRC.orkavault}
      alt={label ?? NAME[app] ?? "OrkaVault"}
      className={["ok-mark", size || "", className].filter(Boolean).join(" ")}
      draggable={false}
    />
  );
}
