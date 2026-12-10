import { afterEach, describe, expect, it } from 'vitest';
import {
  CHAT_LIMITS,
  ChatRequestError,
  describeAiError,
  parseChatBody,
  readLimitedText,
  redactSecrets,
} from '@/lib/ai/chatRequest';
import { clientIp, consume, setRateStore } from '@/lib/rateLimit/limit';
import { MemoryRateStore } from '@/lib/rateLimit/memoryStore';
import { RATE_POLICIES } from '@/lib/rateLimit/policies';

const user = (content: string) => ({ role: 'user', content });

function streamRequest(body: string | null, declared?: string): Request {
  const headers = new Headers();
  if (declared) headers.set('content-length', declared);
  const stream =
    body === null
      ? null
      : new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(body));
            controller.close();
          },
        });
  return { headers, body: stream } as unknown as Request;
}

describe('parseChatBody', () => {
  it('accepts a normal question and strips invisible characters', () => {
    const messages = parseChatBody(
      JSON.stringify({ messages: [user('  Ryzen\u200B 5 under 20000\u0000 ')] })
    );
    expect(messages).toEqual([{ role: 'user', content: 'Ryzen 5 under 20000' }]);
  });

  it('rejects malformed JSON with a 400', () => {
    try {
      parseChatBody('{oops');
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ChatRequestError);
      expect((error as ChatRequestError).status).toBe(400);
      expect((error as ChatRequestError).code).toBe('INVALID_JSON');
    }
  });

  it('rejects unknown keys so a caller cannot choose a model or token budget', () => {
    const body = JSON.stringify({ messages: [user('hi')], model: 'gemini-3.6-flash' });
    expect(() => parseChatBody(body)).toThrow(ChatRequestError);
  });

  it('rejects more messages than the limit', () => {
    const messages = Array.from({ length: CHAT_LIMITS.maxMessages + 1 }, (_, i) => user(`q${i}`));
    expect(() => parseChatBody(JSON.stringify({ messages }))).toThrow(ChatRequestError);
  });

  it('requires the last turn to come from the shopper', () => {
    expect(() =>
      parseChatBody(JSON.stringify({ messages: [{ role: 'assistant', content: 'hi' }] }))
    ).toThrow(ChatRequestError);
  });

  it('rejects a conversation over the total character budget', () => {
    const chunk = 'x'.repeat(CHAT_LIMITS.maxMessageChars);
    const messages = Array.from(
      { length: Math.ceil(CHAT_LIMITS.maxTotalChars / CHAT_LIMITS.maxMessageChars) + 1 },
      () => user(chunk)
    );
    expect(() => parseChatBody(JSON.stringify({ messages }))).toThrow(ChatRequestError);
  });

  it('rejects a message that is only control characters', () => {
    expect(() => parseChatBody(JSON.stringify({ messages: [user('\u0000\u200B')] }))).toThrow(
      ChatRequestError
    );
  });
});

describe('readLimitedText', () => {
  it('reads a body under the limit', async () => {
    await expect(readLimitedText(streamRequest('{"a":1}'), 32)).resolves.toBe('{"a":1}');
  });

  it('rejects a declared content-length over the limit without reading', async () => {
    await expect(readLimitedText(streamRequest('hello', '999'), 10)).rejects.toBeInstanceOf(
      ChatRequestError
    );
  });

  it('stops a chunked body that grows past the limit', async () => {
    await expect(readLimitedText(streamRequest('x'.repeat(64)), 10)).rejects.toBeInstanceOf(
      ChatRequestError
    );
  });
});

describe('error reporting', () => {
  it('redacts provider keys and query-string secrets', () => {
    const text = 'failed AIzaSyABC1234567890abcdefghijklmnop and ?key=secret123';
    const out = redactSecrets(text);
    expect(out).not.toContain('AIzaSyABC1234567890abcdefghijklmnop');
    expect(out).not.toContain('secret123');
    expect(out).toContain('AIza***');
  });

  it('keeps secrets out of the loggable error shape', () => {
    const error = Object.assign(
      new Error('401 with key AIzaSyABC1234567890abcdefghijklmnop'),
      { status: 401 }
    );
    const info = describeAiError(error);
    expect(info.message).not.toContain('AIzaSyABC1234567890abcdefghijklmnop');
    expect(info.status).toBe(401);
    expect(info.busy).toBe(false);
  });

  it('flags provider throttling as busy', () => {
    const error = Object.assign(new Error('429 Too Many Requests'), { status: 429 });
    expect(describeAiError(error).busy).toBe(true);
  });
});

describe('clientIp', () => {
  it('uses the proxy-set real IP first', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' }))).toBe(
      '9.9.9.9'
    );
  });

  it('takes the right-most forwarded hop, not the spoofable left-most', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('5.6.7.8');
  });

  it('falls back to a stable placeholder', () => {
    expect(clientIp(new Headers())).toBe('unknown');
  });
});

describe('advisor rate limits', () => {
  afterEach(() => {
    setRateStore(null);
  });

  it('blocks a visitor after the per-minute allowance', async () => {
    setRateStore(new MemoryRateStore());
    const ip = '198.51.100.20';
    for (let i = 0; i < RATE_POLICIES.ai.limit; i += 1) {
      await expect(consume('ai', { ip })).resolves.toMatchObject({ ok: true });
    }
    const blocked = await consume('ai', { ip });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('keeps a closed daily budget for the advisor', () => {
    expect(RATE_POLICIES.aiDaily.windowMs).toBe(24 * 60 * 60 * 1000);
    expect(RATE_POLICIES.aiDaily.ipLimit).toBeGreaterThanOrEqual(10);
    expect(RATE_POLICIES.ai.failOpen).toBe(false);
    expect(RATE_POLICIES.aiDaily.failOpen).toBe(false);
  });
});
