import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

import Alert from "@/components/Alert";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import FormField from "@/components/FormField";
import PasswordInput from "@/components/PasswordInput";
import SocialSignIn from "@/components/SocialSignIn";
import { apiFetch, describeError } from "@/lib/client/api";
import { useAuth } from "@/lib/client/AuthContext";
import { safeNextPath } from "@/lib/nextPath";
import { redirectIfSignedIn } from "@/lib/pageAuth";
import type { PublicUser } from "@/lib/types";
import styles from "@/styles/AuthForm.module.css";

export const getServerSideProps = redirectIfSignedIn();

interface FieldErrors {
  identifier?: string;
  password?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { setUser } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const next = safeNextPath(router.query.next);
  const passwordReset = router.query.reset === "1";
  const signupHref = next ? `/signup?next=${encodeURIComponent(next)}` : "/signup";

  function finishSignIn(user: PublicUser) {
    setUser(user);
    void router.replace(next ?? "/home");
  }

  function showSocialError(message: string) {
    setFormError(message);
  }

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

    if (!password) {
      errors.password = "Enter your password.";
    }

    setFieldErrors(errors);
    setFormError(null);

    if (errors.identifier || errors.password) {
      (errors.identifier ? identifierRef : passwordRef).current?.focus();
      return;
    }

    setSubmitting(true);

    try {
      const result = await apiFetch<{ user: PublicUser }>("/api/auth/login", {
        body: { identifier: trimmedIdentifier, password, remember, session: "cookie" },
        method: "POST",
      });

      // Leave the button disabled while navigating away.
      finishSignIn(result.user);
    } catch (error) {
      setFormError(describeError(error));
      setPassword("");
      setSubmitting(false);
      passwordRef.current?.focus();
    }
  }

  return (
    <AuthLayout
      footer={
        <p>
          Don&apos;t have an account? <Link href={signupHref}>Sign up</Link>
        </p>
      }
      subtitle="Welcome back. Sign in to continue."
      title="Sign in"
    >
      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
        {passwordReset && !formError ? <Alert kind="success">Password updated. Sign in with your new password.</Alert> : null}
        {formError ? <Alert kind="error">{formError}</Alert> : null}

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

        <PasswordInput
          autoComplete="current-password"
          error={fieldErrors.password}
          label="Password"
          name="password"
          onChange={(event) => setPassword(event.target.value)}
          ref={passwordRef}
          required
          value={password}
        />

        <div className={styles.row}>
          <label className={styles.checkbox}>
            <input checked={remember} name="remember" onChange={(event) => setRemember(event.target.checked)} type="checkbox" />
            Remember me
          </label>
          <Link href="/forgot-password">Forgot password?</Link>
        </div>

        <Button className={styles.submit} loading={submitting} type="submit">
          {submitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      <SocialSignIn mode="login" onError={showSocialError} onSuccess={finishSignIn} remember={remember} />

      <ul className={styles.links}>
        <li>
          <Link href="/recover-account">Forgot which email or phone you used?</Link>
        </li>
      </ul>
    </AuthLayout>
  );
}
