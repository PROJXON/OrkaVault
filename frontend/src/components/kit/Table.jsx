import React, { useMemo, useState } from "react";
import Icon from "./Icon";

/*
 * Table (COMPONENTS 26): sortable heads, names left, numbers right
 * (tabular figures), no inner scroll — the first `n` rows, then "Show all N".
 *
 * cols: [{ key, label, icon, num, sortable = true, render(row), sortValue(row) }]
 *   render: the cell's node (default: row[key]);
 *   sortValue: what sorting compares (default: row[key]).
 * rows: array of objects; rowKey(row) gives the React key (default row.id).
 * empty: node shown when there are no rows (use <Empty>).
 */
export default function Table({ cols, rows, rowKey = (r) => r.id, n, empty, onRowClick, caption, className = "" }) {
  const [sort, setSort] = useState({ key: null, dir: "ascending" });
  const [all, setAll] = useState(false);

  const sorted = useMemo(() => {
    if (!sort.key) return rows;
    const col = cols.find((c) => c.key === sort.key);
    const get = col?.sortValue || ((r) => r[sort.key]);
    const out = [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const d = col?.num ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return sort.dir === "ascending" ? d : -d;
    });
    return out;
  }, [rows, cols, sort]);

  const shown = n && !all && sorted.length > n ? sorted.slice(0, n) : sorted;

  const toggleSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "ascending" ? "descending" : "ascending" } : { key, dir: "ascending" }));

  if (!rows.length && empty) return empty;

  return (
    <>
      <div className="ok-wrapx">
        <table className={`ok-table ${className}`}>
          {caption && <caption className="ok-sr">{caption}</caption>}
          <thead>
            <tr>
              {cols.map((c) => {
                const active = sort.key === c.key;
                const ariaSort = active ? sort.dir : "none";
                const sortable = c.sortable !== false;
                return (
                  <th key={c.key} className={c.num ? "num" : undefined} aria-sort={sortable ? ariaSort : undefined} scope="col">
                    {sortable ? (
                      <button type="button" onClick={() => toggleSort(c.key)}>
                        {c.icon && <Icon name={c.icon} size={14} />}
                        {c.label}
                        <Icon name={active ? (sort.dir === "ascending" ? "ui.sort-up" : "ui.sort-down") : "ui.sort"} size={12} />
                      </button>
                    ) : (
                      <>
                        {c.icon && <Icon name={c.icon} size={14} />}
                        {c.label}
                      </>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                style={onRowClick ? { cursor: "pointer" } : undefined}
              >
                {cols.map((c) => (
                  <td key={c.key} className={c.num ? "num" : undefined}>
                    {c.render ? c.render(r) : r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {n && !all && sorted.length > n && (
        <button type="button" className="ok-btn text sm ok-showall" onClick={() => setAll(true)}>
          <span>Show all {sorted.length}</span>
        </button>
      )}
    </>
  );
}
