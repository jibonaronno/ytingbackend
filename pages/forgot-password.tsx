import type { GetServerSideProps } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

import Alert from "@/components/Alert";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import FormField from "@/components/FormField";
import { apiFetch, describeError } from "@/lib/client/api";
import { isDeliveryConfigured, shouldExposeDevCodes } from "@/lib/notify";
import styles from "@/styles/AuthForm.module.css";
import recoveryStyles from "@/styles/Recovery.module.css";

interface ForgotPasswordProps {
  deliveryAvailable: boolean;
}

interface ForgotPasswordResponse {
  message: string;
  channel: "email" | "sms";
  expiresInMinutes: number;
  devCode?: string;
}

/** Read once (and removed) by /reset-password. Holds no credentials. */
const HANDOVER_KEY = "yting.passwordReset";

export const getServerSideProps: GetServerSideProps<ForgotPasswordProps> = async () => ({
  props: { deliveryAvailable: isDeliveryConfigured() || shouldExposeDevCodes() },
});

export default function ForgotPasswordPage({ deliveryAvailable }: ForgotPasswordProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [identifierError, setIdentifierError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const trimmedIdentifier = identifier.trim();

    setFormError(null);

    if (!trimmedIdentifier) {
      setIdentifierError("Enter your phone number or email.");
      identifierRef.current?.focus();
      return;
    }

    setIdentifierError(undefined);
    setSubmitting(true);

    try {
      const result = await apiFetch<ForgotPasswordResponse>("/api/auth/forgot-password", {
        body: { identifier: trimmedIdentifier },
        method: "POST",
      });

      try {
        window.sessionStorage.setItem(
          HANDOVER_KEY,
          JSON.stringify({
            channel: result.channel,
            devCode: typeof result.devCode === "string" ? result.devCode : undefined,
            expiresInMinutes: result.expiresInMinutes,
            identifier: trimmedIdentifier,
          }),
        );
      } catch {
        // Storage can be unavailable (private mode); the next page has its own identifier field.
      }

      // Leave the button disabled while navigating away.
      void router.push("/reset-password");
    } catch (error) {
      setFormError(describeError(error));
      setSubmitting(false);
      identifierRef.current?.focus();
    }
  }

  return (
    <AuthLayout
      subtitle="Enter the phone number or email on your account and we will send you a code to reset your password."
      title="Reset your password"
    >
      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
        {deliveryAvailable ? null : (
          <Alert kind="info">
            <strong className={recoveryStyles.noticeTitle}>Codes cannot be sent yet</strong>
            Sending codes by email or text message is not set up on this site yet, so a reset code cannot reach you. Please
            contact support to reset your password.
          </Alert>
        )}
        {formError ? <Alert kind="error">{formError}</Alert> : null}

        <FormField
          autoCapitalize="off"
          autoComplete="username"
          autoCorrect="off"
          error={identifierError}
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

        <Button className={styles.submit} loading={submitting} type="submit">
          {submitting ? "Sending code..." : "Send reset code"}
        </Button>
      </form>

      <ul className={styles.links}>
        <li>
          <Link href="/login">Back to sign in</Link>
        </li>
        <li>
          <Link href="/recover-account">Forgot which email or phone you used?</Link>
        </li>
      </ul>
    </AuthLayout>
  );
}
