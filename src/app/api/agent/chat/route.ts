import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  CHAT_LIMITS,
  ChatRequestError,
  describeAiError,
  parseChatBody,
  readLimitedText,
  type ChatTurn,
} from '@/lib/ai/chatRequest';
import {
  getRequestTimeoutMs,
  isAuthRequiredForAi,
  isGeminiConfigured,
  runCatalogAgent,
} from '@/lib/ai/gemini';
import { securityLog } from '@/lib/auth/securityLog';
import { captureException } from '@/lib/launch/sentry';
import { clientIp, consume } from '@/lib/rateLimit/limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' } as const;

/**
 * Error responses are deliberately generic: no stack traces, provider names,
 * key names or configuration hints. Details go to the server log only.
 */
function problem(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json(
    { error: { code, message }, reply: message },
    { status, headers: { ...NO_STORE, ...headers } }
  );
}

function hasSessionCookie(req: NextRequest): boolean {
  return Boolean(
    req.cookies.get('next-auth.session-token') || req.cookies.get('__Secure-next-auth.session-token')
  );
}

/** Imported lazily so the public advisor path does not load next-auth. */
async function signedInUserId(): Promise<string | null> {
  try {
    const [{ getServerSession }, { authOptions }] = await Promise.all([
      import('next-auth'),
      import('@/lib/auth/options'),
    ]);
    const session = await getServerSession(authOptions);
    return session?.user?.id || null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  if (!isGeminiConfigured()) {
    return problem(503, 'AI_NOT_CONFIGURED', 'The product advisor is temporarily unavailable.');
  }

  const contentType = req.headers.get('content-type') || '';
  if (!/^application\/json\b/i.test(contentType)) {
    return problem(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request format.');
  }

  // Reject an oversized body before reading a single byte of it.
  const declared = req.headers.get('content-length');
  if (declared && Number(declared) > CHAT_LIMITS.maxBodyBytes) {
    return problem(413, 'PAYLOAD_TOO_LARGE', 'That message is too long. Please shorten it.');
  }

  const authRequired = isAuthRequiredForAi();
  let userId: string | null = null;
  if (authRequired || hasSessionCookie(req)) {
    userId = await signedInUserId();
  }
  if (authRequired && !userId) {
    return problem(401, 'UNAUTHORIZED', 'Please sign in to use the product advisor.');
  }

  const ip = clientIp(req.headers);

  // Per-visitor window. This runs before parsing so a loop of junk requests
  // still costs the sender quota instead of CPU.
  const perVisitor = await consume('ai', { ip, userId: userId ?? undefined });
  if (!perVisitor.ok) {
    return problem(
      429,
      'RATE_LIMITED',
      'Too many questions in a short time. Please wait a minute and try again.',
      { 'Retry-After': String(perVisitor.retryAfterSec) }
    );
  }

  let messages: ChatTurn[];
  try {
    messages = parseChatBody(await readLimitedText(req));
  } catch (error) {
    if (error instanceof ChatRequestError) {
      return problem(error.status, error.code, error.message);
    }
    return problem(400, 'INVALID_REQUEST', 'Invalid chat request.');
  }

  // Global daily budget, counted only for valid requests so junk traffic
  // cannot burn the store's whole allowance.
  const daily = await consume('aiDaily', { ip: 'global' });
  if (!daily.ok) {
    securityLog('ai_daily_cap_reached', { retryAfterSec: daily.retryAfterSec });
    return problem(
      503,
      'AI_DAILY_CAP',
      'The advisor has reached its limit for today. Please try again tomorrow.'
    );
  }

  const requestId = randomUUID();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getRequestTimeoutMs());

  try {
    const { reply, products } = await runCatalogAgent(messages, { signal: controller.signal });
    return NextResponse.json({ reply, products }, { headers: NO_STORE });
  } catch (error) {
    const info = describeAiError(error);
    securityLog('ai_chat_failed', {
      requestId,
      name: info.name,
      code: info.code,
      status: info.status,
      busy: info.busy,
      aborted: controller.signal.aborted,
      message: info.message,
    });
    await captureException(new Error(info.message), { scope: 'ai_chat', requestId });

    if (controller.signal.aborted) {
      return problem(504, 'AI_TIMEOUT', 'The advisor took too long to reply. Please try again.');
    }
    if (info.busy) {
      return problem(503, 'AI_BUSY', 'The advisor is busy right now. Please try again in a moment.');
    }
    return problem(502, 'AI_UNAVAILABLE', 'The advisor is unavailable right now. Please try again.');
  } finally {
    clearTimeout(timer);
  }
}
