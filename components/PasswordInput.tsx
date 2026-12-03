import { useState } from "react";

import { FieldFrame, useFieldIds } from "@/components/FormField";
import type { FormFieldProps } from "@/components/FormField";
import styles from "@/styles/Form.module.css";

export type PasswordInputProps = FormFieldProps;

export default function PasswordInput({ label, error, hint, className, type: _type, ...inputProps }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const { describedBy, errorId, hintId, id } = useFieldIds({ ...inputProps, error, hint });

  void _type;

  return (
    <FieldFrame error={error} errorId={errorId} hint={hint} hintId={hintId} id={id} label={label}>
      <div className={styles.passwordWrap}>
        <input
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          {...inputProps}
          aria-describedby={describedBy}
          aria-invalid={error ? true : inputProps["aria-invalid"]}
          className={className ? `${styles.input} ${className}` : styles.input}
          id={id}
          type={visible ? "text" : "password"}
        />
        <button
          aria-controls={id}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className={styles.toggle}
          disabled={inputProps.disabled}
          onClick={() => setVisible((value) => !value)}
          type="button"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </FieldFrame>
  );
}
