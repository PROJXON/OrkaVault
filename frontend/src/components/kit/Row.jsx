import React from "react";
import ChipIcon from "./ChipIcon";
import Status from "./Status";
import Health from "./Health";
import Heart from "./Heart";

/*
 * Catalog row (COMPONENTS 18): icon chip · title · meta · status icon ·
 * health · heart. Selected is a brand tint, not a border.
 * Put rows inside <RowList label="…"> (role="listbox"). Enter / Space select.
 *  meta: extra nodes on the second line (tags, "3 days ago", …)
 *  end:  extra nodes before the health ring
 *  fav / onFav: the heart (omit onFav for no heart)
 */
export function RowList({ label, children, className = "" }) {
  return (
    <div className={`ok-list ${className}`} role="listbox" aria-label={label}>
      {children}
    </div>
  );
}

export default function Row({
  icon = "object.doc",
  tone = "brand",
  title,
  meta,
  status,
  statusLabel,
  health,
  end,
  fav,
  onFav,
  selected = false,
  onSelect,
  className = "",
}) {
  const select = () => onSelect?.();
  return (
    <div
      className={`ok-row ${className}`}
      role="option"
      tabIndex={0}
      aria-selected={!!selected}
      onClick={select}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select();
        }
      }}
    >
      <ChipIcon icon={icon} tone={tone} size="lg" />
      <span className="ok-grow">
        <span className="t ok-ell" style={{ display: "block" }}>{title}</span>
        {(meta || status) && (
          <span className="meta">
            {status && <Status kind={status} label={statusLabel} iconOnly />}
            {meta}
          </span>
        )}
      </span>
      <span className="end">
        {end}
        {health != null && <Health value={health} />}
        {onFav && <Heart on={fav} label={`Favorite ${typeof title === "string" ? title : ""}`.trim()} onChange={onFav} />}
      </span>
    </div>
  );
}
