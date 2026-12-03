export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface DatabaseUserRecord {
  user_id: string;
  username: string;
  email: string;
  password_hash: string | null;
  phone_number: string | null;
  phone_country_code: string | null;
  phone_verified: boolean;
  phone_verification_token: string | null;
  phone_verification_attempts: number;
  email_verified: boolean;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  gender: string | null;
  profile_picture_url: string | null;
  country: string | null;
  continent: string | null;
  timezone: string | null;
  preferred_language: string;
  account_status: string;
  is_active: boolean;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
  last_login: string | null;
  phone_verified_at: string | null;
  two_factor_enabled: boolean;
  two_factor_secret: string | null;
  failed_login_attempts: number;
  account_locked_until: string | null;
  metadata: Json | null;
  google_sub: string | null;
}

export interface PhoneVerificationTokenRecord {
  token_id: string;
  user_id: string;
  otp_code: string;
  is_used: boolean;
  expires_at: string;
  created_at: string;
}

export interface LoginAuditLogRecord {
  log_id: string;
  user_id: string;
  login_time: string;
  ip_address: string | null;
  device_info: Json | null;
  success: boolean | null;
  failure_reason: string | null;
  continent: string | null;
}

export type RecoveryPurpose = "password_reset" | "account_lookup";

export type RecoveryChannel = "email" | "sms";

export interface RefreshSessionRecord {
  session_id: string;
  user_id: string;
  token_hash: string;
  previous_token_hash: string | null;
  rotated_at: string | null;
  remember: boolean;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface AccountRecoveryTokenRecord {
  token_id: string;
  user_id: string;
  purpose: RecoveryPurpose;
  channel: RecoveryChannel;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface AuthRateLimitRecord {
  bucket_key: string;
  window_start: string;
  hit_count: number;
}

export interface Database {
  public: {
    Tables: {
      users: {
        Row: DatabaseUserRecord;
        Insert: Partial<DatabaseUserRecord> & {
          username: string;
          email: string;
        };
        Update: Partial<DatabaseUserRecord>;
        Relationships: [];
      };
      phone_verification_tokens: {
        Row: PhoneVerificationTokenRecord;
        Insert: Partial<PhoneVerificationTokenRecord> & {
          user_id: string;
          otp_code: string;
          expires_at: string;
        };
        Update: Partial<PhoneVerificationTokenRecord>;
        Relationships: [];
      };
      login_audit_log: {
        Row: LoginAuditLogRecord;
        Insert: Partial<LoginAuditLogRecord> & {
          user_id: string;
        };
        Update: Partial<LoginAuditLogRecord>;
        Relationships: [];
      };
      refresh_sessions: {
        Row: RefreshSessionRecord;
        Insert: Partial<RefreshSessionRecord> & {
          user_id: string;
          token_hash: string;
          expires_at: string;
        };
        Update: Partial<RefreshSessionRecord>;
        Relationships: [];
      };
      account_recovery_tokens: {
        Row: AccountRecoveryTokenRecord;
        Insert: Partial<AccountRecoveryTokenRecord> & {
          user_id: string;
          purpose: RecoveryPurpose;
          channel: RecoveryChannel;
          code_hash: string;
          expires_at: string;
        };
        Update: Partial<AccountRecoveryTokenRecord>;
        Relationships: [];
      };
      auth_rate_limits: {
        Row: AuthRateLimitRecord;
        Insert: Partial<AuthRateLimitRecord> & {
          bucket_key: string;
        };
        Update: Partial<AuthRateLimitRecord>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      check_rate_limit: {
        Args: {
          p_key: string;
          p_limit: number;
          p_window_seconds: number;
        };
        Returns: {
          allowed: boolean;
          retry_after_seconds: number;
        }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export interface PublicUser {
  user_id: string;
  username: string;
  email: string;
  phone_number: string | null;
  phone_country_code: string | null;
  phone_verified: boolean;
  email_verified: boolean;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  gender: string | null;
  profile_picture_url: string | null;
  country: string | null;
  continent: string | null;
  timezone: string | null;
  preferred_language: string;
  account_status: string;
  is_active: boolean;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
  last_login: string | null;
  phone_verified_at: string | null;
  metadata: Json | null;
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
  username: string;
  isAdmin: boolean;
  type: "access" | "refresh";
  /** refresh_sessions.session_id */
  sid: string;
  /** Refresh token id; present on refresh tokens only. */
  jti?: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  /** E.164, or national format together with countryIso or phoneCountryCode. */
  phoneNumber: string;
  /** Derived from the email when missing. */
  username?: string;
  /** Calling code hint such as "+880"; the stored value is derived from the parsed number. */
  phoneCountryCode?: string;
  /** ISO 3166-1 alpha-2 hint for a national-format phone number. */
  countryIso?: string;
  /** Derived from the phone number when missing. */
  country?: string;
  /** Derived from the phone number when missing. */
  continent?: string;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
  timezone?: string;
  preferredLanguage?: string;
  metadata?: Json;
}

export interface LoginPayload {
  identifier: string;
  password: string;
  deviceInfo?: Json;
  continent?: string;
  /** ISO 3166-1 alpha-2 hint for a phone identifier typed in national format. */
  countryIso?: string;
}

export interface RefreshTokenPayload {
  refreshToken: string;
}

export interface VerifyPhonePayload {
  /** Only used when the request has no session (older mobile clients). */
  userId?: string;
  otpCode: string;
}
