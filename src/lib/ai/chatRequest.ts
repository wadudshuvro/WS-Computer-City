import { z } from 'zod';

/**
 * Server-side rules for the public product advisor endpoint.
 *
 * Everything here runs on the server only. Keep this module free of Prisma,
 * next-auth and the Google SDK so it can be unit tested in isolation.
 */
export const CHAT_LIMITS = {
  /** Hard cap on the raw request body. Bengali text is 3 bytes/char in UTF-8. */
  maxBodyBytes: 48_000,
  maxMessages: 20,
  maxMessageChars: 4_000,
  maxTotalChars: 10_000,
} as const;

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export type ChatErrorCode = 'INVALID_JSON' | 'INVALID_REQUEST' | 'PAYLOAD_TOO_LARGE';

export class ChatRequestError extends Error {
  readonly code: ChatErrorCode;
  readonly status: 400 | 413;

  constructor(code: ChatErrorCode, status: 400 | 413, message: string) {
    super(message);
    this.name = 'ChatRequestError';
    this.code = code;
    this.status = status;
  }
}

// Control characters, zero-width joiners and bidi overrides are never useful in
// a shop question and are a common way to smuggle hidden prompt text.
const INVISIBLE_AND_CONTROL =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function sanitizeChatText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE_AND_CONTROL, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

const messageSchema = z
  .object({
    role: z.enum(['user', 'assistant']),
    content: z.string().min(1).max(CHAT_LIMITS.maxMessageChars),
  })
  .strict();

// strict() rejects unknown keys, so a caller cannot smuggle `model`,
// `maxOutputTokens` or any other server-side option through the body.
const bodySchema = z
  .object({
    messages: z.array(messageSchema).min(1).max(CHAT_LIMITS.maxMessages),
  })
  .strict();

/** Parses and normalises a raw JSON body. Throws ChatRequestError on bad input. */
export function parseChatBody(raw: string): ChatTurn[] {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ChatRequestError('INVALID_JSON', 400, 'Request body must be valid JSON.');
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    throw new ChatRequestError('INVALID_REQUEST', 400, 'Invalid chat request.');
  }

  const messages: ChatTurn[] = [];
  for (const message of parsed.data.messages) {
    const content = sanitizeChatText(message.content);
    if (content) messages.push({ role: message.role, content });
  }

  if (messages.length === 0) {
    throw new ChatRequestError('INVALID_REQUEST', 400, 'Please type a question.');
  }

  if (messages[messages.length - 1]?.role !== 'user') {
    throw new ChatRequestError('INVALID_REQUEST', 400, 'The last message must come from the shopper.');
  }

  const total = messages.reduce((sum, message) => sum + message.content.length, 0);
  if (total > CHAT_LIMITS.maxTotalChars) {
    throw new ChatRequestError('INVALID_REQUEST', 400, 'This conversation is too long. Please start a new chat.');
  }

  return messages;
}

function tooLarge(): ChatRequestError {
  return new ChatRequestError('PAYLOAD_TOO_LARGE', 413, 'That message is too long. Please shorten it.');
}

/**
 * Reads a request body without buffering more than `maxBytes`.
 * `content-length` is checked first (cheap), then the stream is counted so a
 * chunked request without a declared length cannot exhaust memory.
 */
export async function readLimitedText(req: Request, maxBytes: number = CHAT_LIMITS.maxBodyBytes): Promise<string> {
  const declared = req.headers.get('content-length');
  if (declared && Number(declared) > maxBytes) throw tooLarge();

  if (!req.body) return '';

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Already released or cancelled.
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AIza[0-9A-Za-z_-]{20,}/g, 'AIza***'],
  [/sk-[0-9A-Za-z_-]{16,}/g, 'sk-***'],
  [/([?&](?:key|api_key|apikey|access_token)=)[^&\s"']+/gi, '$1***'],
  [/(authorization:\s*bearer\s+)[^\s"',]+/gi, '$1***'],
  [/(x-goog-api-key:\s*)[^\s"',]+/gi, '$1***'],
];

/** Removes anything that looks like a credential before a message is logged. */
export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

export type SafeErrorInfo = {
  name: string;
  code?: string;
  status?: number;
  /** Redacted. Safe for logs, never for the HTTP response. */
  message: string;
  /** True when the provider throttled us (Gemini 429 / quota). */
  busy: boolean;
};

/** Reduces any thrown value to a log-safe shape. */
export function describeAiError(error: unknown): SafeErrorInfo {
  if (error instanceof ChatRequestError) {
    return { name: error.name, code: error.code, status: error.status, message: error.message, busy: false };
  }

  if (error && typeof error === 'object') {
    const value = error as { name?: unknown; code?: unknown; status?: unknown; message?: unknown };
    const status = typeof value.status === 'number' ? value.status : undefined;
    const message = redactSecrets(
      typeof value.message === 'string' && value.message ? value.message : 'AI request failed'
    ).slice(0, 500);
    return {
      name: typeof value.name === 'string' ? value.name.slice(0, 80) : 'Error',
      code: typeof value.code === 'string' ? value.code.slice(0, 80) : undefined,
      status,
      message,
      busy: status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(message),
    };
  }

  return {
    name: typeof error,
    message: redactSecrets(String(error)).slice(0, 500),
    busy: false,
  };
}
