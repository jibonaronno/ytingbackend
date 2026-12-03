import type { ComponentPropsWithRef } from "react";

import styles from "@/styles/Form.module.css";

export type ButtonProps = ComponentPropsWithRef<"button"> & {
  loading?: boolean;
  variant?: "primary" | "secondary" | "link";
};

export default function Button({ loading = false, variant = "primary", className, disabled, children, ...buttonProps }: ButtonProps) {
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(" ");

  return (
    <button {...buttonProps} aria-busy={loading || undefined} className={classes} disabled={disabled || loading}>
      {loading ? <span aria-hidden="true" className={styles.spinner} /> : null}
      {children}
    </button>
  );
}
