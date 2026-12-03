import type { ReactNode } from "react";

import styles from "@/styles/Form.module.css";

export interface AlertProps {
  kind: "error" | "success" | "info";
  children: ReactNode;
}

const kindClass = {
  error: styles.alertError,
  info: styles.alertInfo,
  success: styles.alertSuccess,
};

export default function Alert({ kind, children }: AlertProps) {
  return (
    <div className={`${styles.alert} ${kindClass[kind]}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}
