import React, { forwardRef, useId, useState } from "react";
import Icon from "./Icon";

/*
 * Input / select / text area (COMPONENTS 12), 38 px.
 * Validation is border + icon + hint, never colour alone, and only after
 * the user leaves the field (blur):
 *  - `error` (string) forces the error state (e.g. a server error);
 *  - `validate(value) => string | null` runs on blur and on later changes;
 *  - `ok` shows the success state.
 * `icon` is the label's type icon. `need` (true or a label) marks a field the
 * banded form counts (BandForm) and adds the star; `required` adds the star
 * and the native attribute.
 * `options`: strings or { value, label }; `placeholder` on a select is a
 * blank first choice.
 */
const Field = forwardRef(function Field(
  {
    label,
    type = "text",
    icon,
    need,
    required,
    hint,
    error,
    ok,
    validate,
    options = [],
    placeholder,
    value,
    onChange,
    onBlur,
    className = "",
    inputClassName = "",
    id: idProp,
    children,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const id = idProp || autoId;
  const hintId = `${id}-hint`;
  const [touched, setTouched] = useState(false);
  const shownError = error || (touched && validate ? validate(value) : null);
  const state = shownError ? "is-error" : ok ? "is-ok" : "";
  const needAttr = need ? { "data-need": need === true ? label : need } : {};
  const common = {
    ref,
    id,
    value,
    onChange,
    onBlur: (e) => {
      setTouched(true);
      onBlur?.(e);
    },
    required,
    "aria-invalid": shownError ? true : undefined,
    "aria-describedby": shownError || hint ? hintId : undefined,
    ...needAttr,
    ...rest,
  };

  let control;
  if (type === "textarea") {
    control = <textarea className={`ok-textarea ${inputClassName}`} placeholder={placeholder} {...common} />;
  } else if (type === "select") {
    control = (
      <select className={`ok-select ${inputClassName}`} {...common}>
        {placeholder != null && <option value="">{placeholder}</option>}
        {options.map((o) => {
          const v = typeof o === "object" ? o.value : o;
          return (
            <option key={v} value={v} disabled={typeof o === "object" ? o.disabled : undefined}>
              {typeof o === "object" ? o.label : o}
            </option>
          );
        })}
        {children}
      </select>
    );
  } else {
    control = (
      <span className="ok-inwrap">
        <input className={`ok-input ${inputClassName}`} type={type} placeholder={placeholder} {...common} />
        {shownError ? <Icon name="status.error" /> : ok ? <Icon name="status.done" /> : null}
      </span>
    );
  }

  return (
    <div className={["ok-field", state, className].filter(Boolean).join(" ")}>
      {label && (
        <label htmlFor={id}>
          {icon && <Icon name={icon} size={14} />}
          {label}
          {(need || required) && <b className="req" aria-hidden="true">*</b>}
        </label>
      )}
      {control}
      {(shownError || hint) && (
        <span className="ok-hint" id={hintId} role={shownError ? "alert" : undefined}>
          {shownError || hint}
        </span>
      )}
    </div>
  );
});

export default Field;
