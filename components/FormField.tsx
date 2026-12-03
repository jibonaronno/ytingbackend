import { useId } from "react";
import type { ComponentPropsWithRef, ReactNode } from "react";

import styles from "@/styles/Form.module.css";

export type FormFieldProps = ComponentPropsWithRef<"input"> & {
  label: string;
  error?: string | null;
  hint?: ReactNode;
};

interface FieldFrameProps {
  id: string;
  label: string;
  hint?: ReactNode;
  hintId: string;
  error?: string | null;
  errorId: string;
  children: ReactNode;
}

/** Ids for an input and its hint/error, plus the merged `aria-describedby`. */
export function useFieldIds(props: Pick<FormFieldProps, "id" | "hint" | "error" | "aria-describedby">) {
  const generatedId = useId();
  const id = props.id ?? `field-${generatedId}`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [props["aria-describedby"], props.hint ? hintId : null, props.error ? errorId : null].filter(Boolean).join(" ") || undefined;

  return { describedBy, errorId, hintId, id };
}

export function FieldFrame({ id, label, hint, hintId, error, errorId, children }: FieldFrameProps) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default function FormField({ label, error, hint, className, ...inputProps }: FormFieldProps) {
  const { describedBy, errorId, hintId, id } = useFieldIds({ ...inputProps, error, hint });

  return (
    <FieldFrame error={error} errorId={errorId} hint={hint} hintId={hintId} id={id} label={label}>
      <input
        {...inputProps}
        aria-describedby={describedBy}
        aria-invalid={error ? true : inputProps["aria-invalid"]}
        className={className ? `${styles.input} ${className}` : styles.input}
        id={id}
      />
    </FieldFrame>
  );
}
