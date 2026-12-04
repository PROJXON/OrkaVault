import React from "react";

/* Loader: the Orka ring, the only loading animation. `lg` = 32 px brand ring. */
export default function Loader({ lg = false, label = "Loading", className = "" }) {
  return <span className={`ok-loader ${lg ? "lg" : ""} ${className}`} role="status" aria-label={label} />;
}
