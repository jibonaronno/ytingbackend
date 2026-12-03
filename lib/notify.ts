export type NotificationChannel = "email" | "sms";

export interface NotificationResult {
  channel: NotificationChannel;
  delivered: boolean;
}

/**
 * Whether one-time codes may be shown in API responses and server logs.
 * Always on outside production builds. In a production build it needs
 * AUTH_EXPOSE_DEV_CODES=true and is still refused on the Vercel production environment.
 */
export function shouldExposeDevCodes() {
  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  return process.env.AUTH_EXPOSE_DEV_CODES === "true" && process.env.VERCEL_ENV !== "production";
}

/**
 * Whether a real provider is wired up for a channel (any channel when omitted).
 * Nothing is configured yet, so codes never reach users outside development.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the channel matters once a provider exists
export function isDeliveryConfigured(channel?: NotificationChannel) {
  return false;
}

export function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  const visible = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));

  return `${visible}${"*".repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export function maskPhone(phoneNumber: string) {
  const digits = phoneNumber.replace(/\D/g, "");
  const prefix = phoneNumber.trim().startsWith("+") ? "+" : "";

  if (digits.length <= 4) {
    return `${prefix}${"*".repeat(digits.length)}`;
  }

  return `${prefix}${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

// No provider is configured yet: nothing is delivered. Message content is only
// logged when dev codes may be exposed, so production logs never contain codes.
function deliverWithStub(channel: NotificationChannel, maskedRecipient: string, content: string): NotificationResult {
  if (shouldExposeDevCodes()) {
    console.info(`[notify:${channel}] stub, not delivered. To ${maskedRecipient}: ${content}`);
  } else {
    console.warn(`[notify:${channel}] no provider configured; message to ${maskedRecipient} was not delivered`);
  }

  return { channel, delivered: false };
}

export async function sendEmail(message: { to: string; subject: string; text: string }): Promise<NotificationResult> {
  return deliverWithStub("email", maskEmail(message.to), `${message.subject} | ${message.text}`);
}

export async function sendSms(message: { to: string; text: string }): Promise<NotificationResult> {
  return deliverWithStub("sms", maskPhone(message.to), message.text);
}
