import React, { forwardRef } from "react";
import Icon from "./Icon";

/* Search box (COMPONENTS 17): the catalog's search. No shortcut hint. */
const SearchBox = forwardRef(function SearchBox({ placeholder = "Search", value, onChange, className = "", ...rest }, ref) {
  return (
    <label className={`ok-searchbox ${className}`}>
      <Icon name="ui.search" />
      <span className="ok-sr">{placeholder}</span>
      <input ref={ref} type="search" placeholder={placeholder} value={value} onChange={(e) => onChange?.(e.target.value, e)} {...rest} />
    </label>
  );
});

export default SearchBox;
