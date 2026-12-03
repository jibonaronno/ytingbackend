import type { NextApiResponse } from "next";

export class HttpError extends Error {
  status: number;
  headers?: Record<string, string>;

  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.headers = headers;
  }
}

/** Sends `{ error }` for an HttpError; logs anything else and sends a generic 500. */
export function sendError(res: NextApiResponse, error: unknown, fallbackMessage: string) {
  if (error instanceof HttpError) {
    for (const [name, value] of Object.entries(error.headers ?? {})) {
      res.setHeader(name, value);
    }

    return res.status(error.status).json({ error: error.message });
  }

  console.error(error);

  return res.status(500).json({ error: fallbackMessage });
}