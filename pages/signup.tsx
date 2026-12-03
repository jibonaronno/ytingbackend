import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";

import Alert from "@/components/Alert";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import CountrySelect from "@/components/CountrySelect";
import type { CountryOption } from "@/components/CountrySelect";
import FormField from "@/components/FormField";
import PasswordInput from "@/components/PasswordInput";
import SocialSignIn from "@/components/SocialSignIn";
import { apiFetch, ApiError, describeError } from "@/lib/client/api";
import { useAuth } from "@/lib/client/AuthContext";
import { getCountryOptions, guessCountryIso } from "@/lib/geo";
import { safeNextPath } from "@/lib/nextPath";
import { redirectIfSignedIn } from "@/lib/pageAuth";
import type { PublicUser } from "@/lib/types";
import styles from "@/styles/AuthForm.module.css";
import signupStyles from "@/styles/Signup.module.css";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MIN_PHONE_DIGITS = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** sessionStorage key read by /verify-phone. Holds a development-only OTP, never a credential. */
const DEV_CODE_STORAGE_KEY = "yting.devPhoneCode";

interface SignupPageProps {
  countries: CountryOption[];
  defaultCountry: string | null;
}

interface RegisterResponse {
  user: PublicUser;
  phoneVerification?: {
    delivered: boolean;
    expiresAt: string | null;
    otpCode?: string;
    phoneVerified?: boolean;
  };
}

type Field = "firstName" | "lastName" | "email" | "country" | "phone" | "password" | "confirmPassword";

type FieldErrors = Partial<Record<Field, string>>;

const FIELD_ORDER: Field[] = ["firstName", "lastName", "email", "country", "phone", "password", "confirmPassword"];

export const getServerSideProps = redirectIfSignedIn<{ countries: CountryOption[]; defaultCountry: string | null }>((context) => {
  const countries = getCountryOptions();
  const guess = guessCountryIso(context.req);

  return {
    countries,
    defaultCountry: guess && countries.some((country) => country.iso === guess) ? guess : null,
  };
});

/** Maps a server validation message to the field it is about, when that is clear. */
function fieldForServerError(error: unknown): Field | null {
  if (!(error instanceof ApiError) || error.status !== 400) {
    return null;
  }

  const message = error.message.toLowerCase();

  if (/first\s?name/.test(message)) {
    return "firstName";
  }

  if (/last\s?name/.test(message)) {
    return "lastName";
  }

  if (message.includes("password")) {
    return "password";
  }

  if (message.includes("phone")) {
    return "phone";
  }

  if (message.includes("email")) {
    return "email";
  }

  return null;
}

export default function SignupPage({ countries, defaultCountry }: SignupPageProps) {
  const router = useRouter();
  const { setUser } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [country, setCountry] = useState(defaultCountry ?? "");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLSelectElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<Field, RefObject<HTMLInputElement | HTMLSelectElement | null>> = {
    confirmPassword: confirmPasswordRef,
    country: countryRef,
    email: emailRef,
    firstName: firstNameRef,
    lastName: lastNameRef,
    password: passwordRef,
    phone: phoneRef,
  };

  const next = safeNextPath(router.query.next);
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";
  const loginHref = `/login${nextQuery}`;

  function finishSocialSignIn(user: PublicUser) {
    setUser(user);
    void router.replace(next ?? "/home");
  }

  function showSocialError(message: string) {
    setFormError(message);
  }

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    const trimmedPhone = phone.trim();

    if (!firstName.trim()) {
      errors.firstName = "Enter your first name.";
    }

    if (!email.trim()) {
      errors.email = "Enter your email address.";
    } else if (!EMAIL_PATTERN.test(email.trim())) {
      errors.email = "Enter a valid email address, like name@example.com.";
    }

    if (!country && !trimmedPhone.startsWith("+")) {
      errors.country = "Select your country, or enter the phone number with + and the country code.";
    }

    if (!trimmedPhone) {
      errors.phone = "Enter your phone number.";
    } else if (trimmedPhone.replace(/\D/g, "").length < MIN_PHONE_DIGITS) {
      errors.phone = "Enter a valid phone number.";
    }

    if (!password) {
      errors.password = "Create a password.";
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (password.length > MAX_PASSWORD_LENGTH) {
      errors.password = `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
    }

    if (!confirmPassword) {
      errors.confirmPassword = "Confirm your password.";
    } else if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }

    return errors;
  }

  function focusFirstError(errors: FieldErrors) {
    const first = FIELD_ORDER.find((field) => errors[field]);

    if (first) {
      fieldRefs[first].current?.focus();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submittingRef.current) {
      return;
    }

    const errors = validate();

    setFieldErrors(errors);
    setFormError(null);

    if (Object.keys(errors).length > 0) {
      focusFirstError(errors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();

    try {
      const result = await apiFetch<RegisterResponse>("/api/auth/register", {
        body: {
          countryIso: country || undefined,
          email: email.trim(),
          firstName: trimmedFirstName || undefined,
          lastName: trimmedLastName || undefined,
          password,
          phoneNumber: phone.trim(),
          remember: true,
          session: "cookie",
        },
        method: "POST",
      });

      setUser(result.user);

      const verification = result.phoneVerification;
      const devCode = verification?.otpCode;
      const needsVerification = Boolean(result.user.phone_number) && !result.user.phone_verified;

      if (needsVerification && (verification?.delivered || devCode)) {
        if (devCode) {
          try {
            window.sessionStorage.setItem(DEV_CODE_STORAGE_KEY, JSON.stringify({ code: devCode, userId: result.user.user_id }));
          } catch {
            // Storage can be unavailable (private mode); the code is only a development convenience.
          }
        }

        // Leave the button disabled while navigating away.
        void router.replace(`/verify-phone${nextQuery}`);
        return;
      }

      void router.replace(next ?? "/home");
    } catch (error) {
      const field = fieldForServerError(error);
      const message = describeError(error);

      setFormError(message);

      if (field) {
        setFieldErrors({ [field]: message });
        fieldRefs[field].current?.focus();
      }

      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      footer={
        <p>
          Already have an account? <Link href={loginHref}>Sign in</Link>
        </p>
      }
      subtitle="Create your Yting account."
      title="Sign up"
    >
      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
        {formError ? <Alert kind="error">{formError}</Alert> : null}

        <div className={signupStyles.nameRow}>
          <FormField
            autoComplete="given-name"
            error={fieldErrors.firstName}
            label="First name"
            maxLength={100}
            name="firstName"
            onChange={(event) => setFirstName(event.target.value)}
            ref={firstNameRef}
            required
            type="text"
            value={firstName}
          />

          <FormField
            autoComplete="family-name"
            error={fieldErrors.lastName}
            label="Last name"
            maxLength={100}
            name="lastName"
            onChange={(event) => setLastName(event.target.value)}
            ref={lastNameRef}
            type="text"
            value={lastName}
          />
        </div>

        <FormField
          autoCapitalize="off"
          autoComplete="email"
          autoCorrect="off"
          error={fieldErrors.email}
          label="Email"
          name="email"
          onChange={(event) => setEmail(event.target.value)}
          ref={emailRef}
          required
          spellCheck={false}
          type="email"
          value={email}
        />

        <CountrySelect
          autoComplete="country"
          className={signupStyles.select}
          countries={countries}
          error={fieldErrors.country}
          label="Country"
          name="countryIso"
          onChange={(event) => setCountry(event.target.value)}
          placeholder={defaultCountry ? undefined : "Select your country"}
          ref={countryRef}
          value={country}
        />

        <FormField
          autoComplete="tel-national"
          error={fieldErrors.phone}
          hint={
            <>
              Enter it without the country code, or with + and the country code, for example <span dir="ltr">+8801712345678</span>.
            </>
          }
          inputMode="tel"
          label="Phone number"
          name="phoneNumber"
          onChange={(event) => setPhone(event.target.value)}
          ref={phoneRef}
          required
          type="tel"
          value={phone}
        />

        <PasswordInput
          autoComplete="new-password"
          error={fieldErrors.password}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          label="Password"
          name="password"
          onChange={(event) => setPassword(event.target.value)}
          ref={passwordRef}
          required
          value={password}
        />

        <PasswordInput
          autoComplete="new-password"
          error={fieldErrors.confirmPassword}
          label="Confirm password"
          name="confirmPassword"
          onChange={(event) => setConfirmPassword(event.target.value)}
          ref={confirmPasswordRef}
          required
          value={confirmPassword}
        />

        <Button className={styles.submit} loading={submitting} type="submit">
          {submitting ? "Creating account..." : "Create account"}
        </Button>
      </form>

      <SocialSignIn mode="signup" onError={showSocialError} onSuccess={finishSocialSignIn} remember />
    </AuthLayout>
  );
}
