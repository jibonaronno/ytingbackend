import { useEffect, useRef, useState } from "react";

import { apiFetch, describeError } from "@/lib/client/api";
import type { PublicUser } from "@/lib/types";
import authStyles from "@/styles/AuthForm.module.css";
import styles from "@/styles/SocialSignIn.module.css";

export interface SocialSignInProps {
  mode: "login" | "signup";
  remember?: boolean;
  onSuccess: (user: PublicUser) => void;
  onError: (message: string) => void;
}

type CredentialHandler = (credential: string) => void;

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";
const GSI_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const LOAD_ERROR = "Google sign-in could not be loaded. Check your connection or try again later.";
const MAX_BUTTON_WIDTH = 400;
const MIN_BUTTON_WIDTH = 200;

// Shared by every mounted button: the script loads once and `initialize` runs once per page.
let gsiPromise: Promise<void> | null = null;
let gsiInitialized = false;
let activeHandler: CredentialHandler | null = null;

function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }

  gsiPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");

    script.async = true;
    script.src = GSI_SCRIPT_URL;
    script.onload = () => (window.google?.accounts?.id ? resolve() : reject(new Error("Google Identity Services did not initialize")));
    script.onerror = () => reject(new Error("Google Identity Services failed to load"));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    // Allow a later mount to retry.
    gsiPromise = null;
    document.querySelector(`script[src="${GSI_SCRIPT_URL}"]`)?.remove();
    throw error;
  });

  return gsiPromise;
}

function initializeGsi() {
  if (gsiInitialized || !window.google) {
    return;
  }

  window.google.accounts.id.initialize({
    auto_select: false,
    callback: (response) => activeHandler?.(response.credential),
    client_id: CLIENT_ID,
  });
  gsiInitialized = true;
}

/** "Sign in with Google" button with an "or" divider; renders nothing when Google sign-in is not configured. */
export default function SocialSignIn({ mode, onError, onSuccess, remember }: SocialSignInProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ onError, onSuccess, remember });
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    latest.current = { onError, onSuccess, remember };
  });

  useEffect(() => {
    if (!CLIENT_ID) {
      return;
    }

    let active = true;
    let pending = false;

    async function handleCredential(credential: string) {
      if (!active || pending) {
        return;
      }

      pending = true;

      try {
        const result = await apiFetch<{ user: PublicUser }>("/api/auth/google", {
          body: { credential, remember: latest.current.remember ?? true, session: "cookie" },
          method: "POST",
        });

        if (active) {
          latest.current.onSuccess(result.user);
        }
      } catch (error) {
        if (active) {
          latest.current.onError(describeError(error));
        }
      } finally {
        pending = false;
      }
    }

    const ownHandler: CredentialHandler = (credential) => void handleCredential(credential);

    activeHandler = ownHandler;

    loadGsi()
      .then(() => {
        const container = containerRef.current;

        if (!active || !container || !window.google) {
          return;
        }

        initializeGsi();

        const measured = Math.floor(container.getBoundingClientRect().width) || MAX_BUTTON_WIDTH;

        window.google.accounts.id.renderButton(container, {
          size: "large",
          text: mode === "signup" ? "signup_with" : "signin_with",
          theme: "outline",
          width: Math.max(MIN_BUTTON_WIDTH, Math.min(MAX_BUTTON_WIDTH, measured)),
        });
      })
      .catch(() => {
        if (active) {
          setUnavailable(true);
          latest.current.onError(LOAD_ERROR);
        }
      });

    return () => {
      active = false;

      if (activeHandler === ownHandler) {
        activeHandler = null;
      }
    };
  }, [mode]);

  if (!CLIENT_ID || unavailable) {
    return null;
  }

  return (
    <>
      <div className={authStyles.divider}>or</div>
      <div className={styles.button} ref={containerRef} />
    </>
  );
}
