import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import type { GetServerSideProps } from "next";
import type { FormEvent } from "react";

import Alert from "@/components/Alert";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import FormField from "@/components/FormField";
import { apiFetch, ApiError, describeError } from "@/lib/client/api";
import { useAuth } from "@/lib/client/AuthContext";
import { safeNextPath } from "@/lib/nextPath";
import { loginRedirectPath } from "@/lib/pageAuth";
import { resolveSession } from "@/lib/session";
import type { PublicUser } from "@/lib/types";
import styles from "@/styles/AuthForm.module.css";
import verifyStyles from "@/styles/VerifyPhone.module.css";

const CODE_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

/** Written by /signup in development builds only. Holds a development OTP, never a credential. */
const DEV_CODE_STORAGE_KEY = "yting.devPhoneCode";

interface VerifyPhonePageProps {
  user: PublicUser;
}

interface ResendResponse {
  message: string;
  phoneVerification: {
    delivered: boolean;
    expiresAt: string | null;
    otpCode?: string;
  };
}

type Notice = { kind: "success" | "info" | "error"; text: string } | null;

export const getServerSideProps: GetServerSideProps<VerifyPhonePageProps> = async (context) => {
  const session = await resolveSession(context.req, context.res);

  if (!session) {
    return { redirect: { destination: loginRedirectPath(context.resolvedUrl), permanent: false } };
  }

  if (!session.user.phone_number || session.user.phone_verified) {
    return { redirect: { destination: safeNextPath(context.query.next) ?? "/home", permanent: false } };
  }

  // Props must be JSON-serializable; this drops any `undefined` values.
  return { props: { user: JSON.parse(JSON.stringify(session.user)) as PublicUser } };
};

function readDevCode(userId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(DEV_CODE_STORAGE_KEY);

    if (raw === null) {
      return null;
    }

    window.sessionStorage.removeItem(DEV_CODE_STORAGE_KEY);

    const parsed = JSON.parse(raw) as { code?: unknown; userId?: unknown };

    return parsed.userId === userId && typeof parsed.code === "string" && /^\d+$/.test(parsed.code) ? parsed.code : null;
  } catch {
    return null;
  }
}

export default function VerifyPhonePage({ user: initialUser }: VerifyPhonePageProps) {
  const router = useRouter();
  const { user: contextUser, setUser } = useAuth();
  const user = contextUser ?? initialUser;
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const busyRef = useRef(false);
  const codeRef = useRef<HTMLInputElement>(null);

  const next = safeNextPath(router.query.next);
  const destination = next ?? "/home";
  const phoneNumber = user.phone_number ?? initialUser.phone_number ?? "";

  useEffect(() => {
    const handedOver = readDevCode(initialUser.user_id);

    if (handedOver) {
      // One-time read of a value only available in the browser.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDevCode(handedOver);
    }
  }, [initialUser.user_id]);

  useEffect(() => {
    if (cooldownUntil === null) {
      return;
    }

    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));

      setSecondsLeft(remaining);

      if (remaining === 0) {
        setCooldownUntil(null);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  function startCooldown(seconds: number) {
    const wait = Math.max(1, Math.ceil(seconds));

    setSecondsLeft(wait);
    setCooldownUntil(Date.now() + wait * 1000);
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busyRef.current) {
      return;
    }

    setFormError(null);

    if (code.length !== CODE_LENGTH) {
      setCodeError(code ? `Enter all ${CODE_LENGTH} digits of the code.` : "Enter the verification code.");
      codeRef.current?.focus();
      return;
    }

    setCodeError(null);
    busyRef.current = true;
    setVerifying(true);

    try {
      const result = await apiFetch<{ message: string; user: PublicUser }>("/api/auth/verify-phone", {
        body: { otpCode: code },
        method: "POST",
      });

      setUser(result.user);
      // Leave the button disabled while navigating away.
      void router.replace(destination);
    } catch (error) {
      const message = describeError(error);

      setFormError(message);

      if (error instanceof ApiError && error.status === 400) {
        setCodeError(message);
      }

      busyRef.current = false;
      setVerifying(false);
      codeRef.current?.focus();
    }
  }

  async function handleResend() {
    if (busyRef.current || cooldownUntil !== null) {
      return;
    }

    busyRef.current = true;
    setResending(true);
    setFormError(null);
    setNotice(null);

    try {
      const result = await apiFetch<ResendResponse>("/api/auth/resend-otp", { body: {}, method: "POST" });
      const { delivered, otpCode } = result.phoneVerification;

      setDevCode(otpCode ?? null);
      setCode("");
      setCodeError(null);

      if (delivered) {
        setNotice({ kind: "success", text: "We sent a new code. Any earlier code no longer works." });
      } else if (!otpCode) {
        setNotice({
          kind: "error",
          text: "Text message delivery is not available yet, so a code cannot reach you. You can skip this step for now and verify your phone later.",
        });
      }

      startCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        startCooldown(error.retryAfter && error.retryAfter > 0 ? error.retryAfter : RESEND_COOLDOWN_SECONDS);
      }

      setFormError(describeError(error));
    } finally {
      busyRef.current = false;
      setResending(false);
    }
  }

  const coolingDown = cooldownUntil !== null && secondsLeft > 0;

  return (
    <AuthLayout
      subtitle={
        <>
          Enter the {CODE_LENGTH}-digit code for{" "}
          <span className={verifyStyles.number} dir="ltr">
            {phoneNumber}
          </span>
          .
        </>
      }
      title="Verify your phone"
    >
      <form className={styles.form} method="post" noValidate onSubmit={handleVerify}>
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        {notice ? <Alert kind={notice.kind}>{notice.text}</Alert> : null}
        {devCode ? (
          <Alert kind="info">
            <strong>Development only:</strong> your verification code is <span className={verifyStyles.devCode}>{devCode}</span>. Real
            users only receive it by text message.
          </Alert>
        ) : null}

        <FormField
          autoComplete="one-time-code"
          className={verifyStyles.code}
          error={codeError}
          inputMode="numeric"
          label="Verification code"
          name="otpCode"
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
          pattern="[0-9]*"
          ref={codeRef}
          required
          type="text"
          value={code}
        />

        <Button className={styles.submit} disabled={resending} loading={verifying} type="submit">
          {verifying ? "Verifying..." : "Verify"}
        </Button>
      </form>

      <div className={verifyStyles.actions}>
        <Button disabled={verifying || coolingDown} loading={resending} onClick={handleResend} type="button" variant="secondary">
          {coolingDown ? `Resend code (${secondsLeft}s)` : "Resend code"}
        </Button>
        <Link href={destination}>Skip for now</Link>
      </div>
      {coolingDown ? <p className={verifyStyles.countdown}>You can request another code in {secondsLeft} second{secondsLeft === 1 ? "" : "s"}.</p> : null}
    </AuthLayout>
  );
}
