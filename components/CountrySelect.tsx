import type { ComponentPropsWithRef, ReactNode } from "react";

import { FieldFrame, useFieldIds } from "@/components/FormField";
import styles from "@/styles/Form.module.css";

export interface CountryOption {
  iso: string;
  name: string;
  callingCode: string;
}

export type CountrySelectProps = Omit<ComponentPropsWithRef<"select">, "children"> & {
  label: string;
  countries: CountryOption[];
  placeholder?: string;
  error?: string | null;
  hint?: ReactNode;
};

/** Native country picker showing "Name (+code)"; the value is the ISO 3166-1 alpha-2 code. */
export default function CountrySelect({ label, countries, placeholder, error, hint, className, ...selectProps }: CountrySelectProps) {
  const { describedBy, errorId, hintId, id } = useFieldIds({ ...selectProps, error, hint });

  return (
    <FieldFrame error={error} errorId={errorId} hint={hint} hintId={hintId} id={id} label={label}>
      <select
        {...selectProps}
        aria-describedby={describedBy}
        aria-invalid={error ? true : selectProps["aria-invalid"]}
        className={className ? `${styles.input} ${className}` : styles.input}
        id={id}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {countries.map((country) => (
          <option key={country.iso} value={country.iso}>
            {`${country.name} (${country.callingCode})`}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}
