import type { GetServerSideProps } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import Alert from "@/components/Alert";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import FormField from "@/components/FormField";
import PasswordInput from "@/components/PasswordInput";
import { ApiError, apiFetch, describeError } from "@/lib/client/api";
import { isDeliveryConfigured, shouldExposeDevCodes } from "@/lib/notify";
import styles from "@/styles/AuthForm.module.css";
import recoveryStyles from "@/styles/Recovery.module.css";

interface ResetPasswordProps {
  deliveryAvailable: boolean;
}

interface FieldErrors {
  identifier?: string;
  code?: string;
  password?: string;
  confirm?: string;
}

interface Handover {
  identifier: string;
  channel: "email" | "sms";
  expiresInMinutes: number;
  devCode?: string;
}

/** Written by /forgot-password. Holds no credentials. */
const HANDOVER_KEY = "yting.passwordReset";
const CODE_LENGTH = 6;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const INVALID_CODE = "Invalid or expired code";

export const getServerSideProps: GetServerSideProps<ResetPasswordProps> = async () => ({
  props: { deliveryAvailable: isDeliveryConfigured() || shouldExposeDevCodes() },
});

function takeHandover(): Handover | null {
  try {
    const raw = window.sessionStorage.getItem(HANDOVER_KEY);

    window.sessionStorage.removeItem(HANDOVER_KEY);

    if (!raw) {
      return null;
    }

    const value = JSON.parse(raw) as Partial<Handover> | null;

    if (!value || typeof value.identifier !== "string" || !value.identifier) {
      return null;
    }

    return {
      channel: value.channel === "sms" ? "sms" : "email",
      devCode: typeof value.devCode === "string" && /^\d+$/.test(value.devCode) ? value.devCode : undefined,
      expiresInMinutes: typeof value.expiresInMinutes === "number" && value.expiresInMinutes > 0 ? value.expiresInMinutes : 15,
      identifier: value.identifier,
    };
  } catch {
    return null;
  }
}

export default function ResetPasswordPage({ deliveryAvailable }: ResetPasswordProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [handover, setHandover] = useState<Handover | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [codeRejected, setCodeRejected] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  // sessionStorage only exists in the browser, so the handover is read after hydration.
  useEffect(() => {
    const received = takeHandover();

    if (!received) {
      return;
    }

    /* eslint-disable react-hooks/set-state-in-effect -- one-time sync from browser storage */
    setHandover(received);
    setIdentifier((current) => current || received.identifier);
    /* eslint-enable react-hooks/set-state-in-effect */
    codeRef.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const trimmedIdentifier = identifier.trim();
    const errors: FieldErrors = {};

    if (!trimmedIdentifier) {
      errors.identifier = "Enter your phone number or email.";
    }

    if (!code) {
      errors.code = "Enter the 6 digit code we sent you.";
    } else if (code.length !== CODE_LENGTH) {
      errors.code = "The code has 6 digits.";
    }

    if (!password) {
      errors.password = "Enter a new password.";
    } else if (password.length < MIN_PASSWORD) {
      errors.password = `Use at least ${MIN_PASSWORD} characters.`;
    } else if (password.length > MAX_PASSWORD) {
      errors.password = `Use at most ${MAX_PASSWORD} characters.`;
    }

    if (!confirm) {
      errors.confirm = "Enter the new password again.";
    } else if (!errors.password && confirm !== password) {
      errors.confirm = "The passwords do not match.";
    }

    setFieldErrors(errors);
    setFormError(null);
    setCodeRejected(false);

    const firstInvalid = errors.identifier
      ? identifierRef
      : errors.code
        ? codeRef
        : errors.password
          ? passwordRef
          : errors.confirm
            ? confirmRef
            : null;

    if (firstInvalid) {
      firstInvalid.current?.focus();
      return;
    }

    setSubmitting(true);

    try {
      await apiFetch<{ message: string }>("/api/auth/reset-password", {
        body: { code, identifier: trimmedIdentifier, newPassword: password },
        method: "POST",
      });

      // Leave the button disabled while navigating away.
      void router.replace("/login?reset=1");
    } catch (error) {
      setSubmitting(false);

      if (error instanceof ApiError && error.message === INVALID_CODE) {
        setFormError("That code is not valid or has expired. Check the code, or request a new one.");
        setCodeRejected(true);
        setCode("");
        codeRef.current?.focus();
        return;
      }

      setFormError(describeError(error));
    }
  }

  const sentBy = handover?.channel === "sms" ? "text message" : "email";

  return (
    <AuthLayout subtitle="Enter the code we sent you and choose a new password." title="Choose a new password">
      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
        {deliveryAvailable ? null : (
          <Alert kind="info">
            <strong className={recoveryStyles.noticeTitle}>Codes cannot be sent yet</strong>
            Sending codes by email or text message is not set up on this site yet, so a reset code cannot reach you. Please
            contact support to reset your password.
          </Alert>
        )}
        {handover && !formError ? (
          <Alert kind="success">
            If an account matches, a reset code has been sent by {sentBy}. It expires in {handover.expiresInMinutes} minutes.
          </Alert>
        ) : null}
        {handover?.devCode ? (
          <Alert kind="info">
            <span className={recoveryStyles.devLabel}>Development only</span>
            Your reset code is{" "}
            <span className={recoveryStyles.code} dir="ltr">
              {handover.devCode}
            </span>
          </Alert>
        ) : null}
        {formError ? (
          <Alert kind="error">
            {formError}
            {codeRejected ? (
              <>
                {" "}
                <Link href="/forgot-password">Request a new code</Link>
              </>
            ) : null}
          </Alert>
        ) : null}

        <FormField
          autoCapitalize="off"
          autoComplete="username"
          autoCorrect="off"
          error={fieldErrors.identifier}
          hint={
            <>
              Phone numbers typed without a country code are read as local numbers. Including the code, for example{" "}
              <span dir="ltr">+8801712345678</span>, always works.
            </>
          }
          label="Phone number or email"
          name="identifier"
          onChange={(event) => setIdentifier(event.target.value)}
          ref={identifierRef}
          required
          spellCheck={false}
          type="text"
          value={identifier}
        />

        <FormField
          autoComplete="one-time-code"
          className={recoveryStyles.codeInput}
          error={fieldErrors.code}
          hint="The 6 digit code from your email or text message."
          inputMode="numeric"
          label="Reset code"
          maxLength={CODE_LENGTH}
          name="code"
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
          pattern="[0-9]*"
          ref={codeRef}
          required
          type="text"
          value={code}
        />

        <PasswordInput
          autoComplete="new-password"
          error={fieldErrors.password}
          hint={`At least ${MIN_PASSWORD} characters.`}
          label="New password"
          name="newPassword"
          onChange={(event) => setPassword(event.target.value)}
          ref={passwordRef}
          required
          value={password}
        />

        <PasswordInput
          autoComplete="new-password"
          error={fieldErrors.confirm}
          label="Confirm new password"
          name="confirmPassword"
          onChange={(event) => setConfirm(event.target.value)}
          ref={confirmRef}
          required
          value={confirm}
        />

        <Button className={styles.submit} loading={submitting} type="submit">
          {submitting ? "Updating password..." : "Update password"}
        </Button>
      </form>

      <ul className={styles.links}>
        <li>
          <Link href="/forgot-password">Request a new code</Link>
        </li>
        <li>
          <Link href="/login">Back to sign in</Link>
        </li>
      </ul>
    </AuthLayout>
  );
}
