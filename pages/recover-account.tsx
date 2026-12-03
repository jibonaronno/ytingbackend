import type { GetServerSideProps } from "next";
import Link from "next/link";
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

interface RecoverAccountProps {
  deliveryAvailable: boolean;
}

interface RecoverAccountResponse {
  message: string;
  channel: "email" | "sms";
  devPreview?: {
    username: string;
    email: string;
    phone: string | null;
  };
}

export const getServerSideProps: GetServerSideProps<RecoverAccountProps> = async () => ({
  props: { deliveryAvailable: isDeliveryConfigured() || shouldExposeDevCodes() },
});

function looksLikeContact(value: string) {
  return value.includes("@") || /^\+?\d{6,20}$/.test(value.replace(/[\s().-]/g, ""));
}

export default function RecoverAccountPage({ deliveryAvailable }: RecoverAccountProps) {
  const [identifier, setIdentifier] = useState("");
  const [identifierError, setIdentifierError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<RecoverAccountResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const trimmedIdentifier = identifier.trim();

    setFormError(null);
    setResult(null);

    if (!trimmedIdentifier) {
      setIdentifierError("Enter an email address or phone number.");
      identifierRef.current?.focus();
      return;
    }

    if (!looksLikeContact(trimmedIdentifier)) {
      setIdentifierError("Enter an email address or phone number, not a username.");
      identifierRef.current?.focus();
      return;
    }

    setIdentifierError(undefined);
    setSubmitting(true);

    try {
      const response = await apiFetch<RecoverAccountResponse>("/api/auth/recover-account", {
        body: { identifier: trimmedIdentifier },
        method: "POST",
      });

      setResult(response);
    } catch (error) {
      setFormError(describeError(error));
      identifierRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  const preview = result?.devPreview;

  return (
    <AuthLayout
      subtitle={
        <p className={recoveryStyles.intro}>
          Enter an email address or phone number you still have access to. If it belongs to an account, we send that contact your
          username and a partly hidden version of your other sign-in detail.
        </p>
      }
      title="Find your account"
    >
      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
        {deliveryAvailable ? null : (
          <Alert kind="info">
            <strong className={recoveryStyles.noticeTitle}>Messages cannot be sent yet</strong>
            Sending messages by email or text message is not set up on this site yet, so your sign-in details cannot reach you.
            Please contact support to find your account.
          </Alert>
        )}
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        {result ? (
          <Alert kind="success">
            {result.message || "If an account matches, we sent its sign-in details to that contact."} Check your{" "}
            {result.channel === "sms" ? "text messages" : "email"}.
          </Alert>
        ) : null}
        {preview ? (
          <Alert kind="info">
            <span className={recoveryStyles.devLabel}>Development only</span>
            <dl className={recoveryStyles.preview}>
              <dt>Username</dt>
              <dd dir="ltr">{preview.username}</dd>
              <dt>Email</dt>
              <dd dir="ltr">{preview.email}</dd>
              <dt>Phone</dt>
              <dd dir="ltr">{preview.phone ?? "none"}</dd>
            </dl>
          </Alert>
        ) : null}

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
          label="Email or phone number"
          name="identifier"
          onChange={(event) => setIdentifier(event.target.value)}
          ref={identifierRef}
          required
          spellCheck={false}
          type="text"
          value={identifier}
        />

        <Button className={styles.submit} loading={submitting} type="submit">
          {submitting ? "Sending..." : "Send my sign-in details"}
        </Button>
      </form>

      <ul className={styles.links}>
        <li>
          <Link href="/login">Back to sign in</Link>
        </li>
        <li>
          <Link href="/forgot-password">Forgot your password?</Link>
        </li>
      </ul>
    </AuthLayout>
  );
}
