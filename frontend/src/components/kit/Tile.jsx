import React from "react";
import ChipIcon from "./ChipIcon";
import Health from "./Health";
import Heart from "./Heart";

/*
 * Catalog tile (COMPONENTS 19): the row's facts as a card, for grid view.
 * Clickable when `onSelect` is given (Enter / Space too).
 */
export default function Tile({ icon = "object.doc", tone = "brand", title, meta, health, fav, onFav, onSelect, className = "" }) {
  const interactive = !!onSelect;
  return (
    <div
      className={`ok-tile ${className}`}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? "button" : undefined}
      onClick={onSelect}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <span className="ok-row-flex">
        <ChipIcon icon={icon} tone={tone} size="lg" />
        <span className="ok-grow" />
        {onFav && <Heart on={fav} label={`Favorite ${typeof title === "string" ? title : ""}`.trim()} onChange={onFav} />}
      </span>
      <span className="ok-h3">{title}</span>
      <span className="ok-row-flex">
        {meta}
        <span className="ok-grow" />
        {health != null && <Health value={health} />}
      </span>
    </div>
  );
}
