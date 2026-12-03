// Minimal types for the parts of Google Identity Services used by components/SocialSignIn.tsx.
export {};

declare global {
  interface GoogleCredentialResponse {
    credential: string;
    select_by?: string;
  }

  interface GoogleIdConfiguration {
    auto_select?: boolean;
    callback: (response: GoogleCredentialResponse) => void;
    cancel_on_tap_outside?: boolean;
    client_id: string;
    context?: "signin" | "signup" | "use";
    ux_mode?: "popup" | "redirect";
  }

  interface GoogleButtonConfiguration {
    logo_alignment?: "left" | "center";
    shape?: "rectangular" | "pill" | "circle" | "square";
    size?: "large" | "medium" | "small";
    text?: "signin_with" | "signup_with" | "continue_with" | "signin";
    theme?: "outline" | "filled_blue" | "filled_black";
    type?: "standard" | "icon";
    width?: number;
  }

  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: GoogleIdConfiguration) => void;
          renderButton: (parent: HTMLElement, options: GoogleButtonConfiguration) => void;
        };
      };
    };
  }
}
