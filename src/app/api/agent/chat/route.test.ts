import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { MemoryRateStore } from '@/lib/rateLimit/memoryStore';
import { setRateStore } from '@/lib/rateLimit/limit';

const state = vi.hoisted(() => ({ configured: true, authRequired: false, runCatalogAgent: vi.fn() }));

vi.mock('@/lib/ai/gemini', () => ({
  isGeminiConfigured: () => state.configured,
  isAuthRequiredForAi: () => state.authRequired,
  getRequestTimeoutMs: () => 1_000,
  runCatalogAgent: (...args: unknown[]) => state.runCatalogAgent(...args),
}));

vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => null) }));
vi.mock('@/lib/auth/options', () => ({ authOptions: {} }));

// Imported after the mocks are registered.
import { POST } from '@/app/api/agent/chat/route';

function request(body: string, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/agent/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

const validBody = JSON.stringify({ messages: [{ role: 'user', content: 'Ryzen 5 under 20000?' }] });

beforeEach(() => {
  setRateStore(new MemoryRateStore());
  state.configured = true;
  state.authRequired = false;
  state.runCatalogAgent.mockReset();
  state.runCatalogAgent.mockResolvedValue({ reply: 'Here is a match.', products: [] });
});

describe('POST /api/agent/chat', () => {
  it('returns a reply without revealing internals', async () => {
    const res = await POST(request(validBody));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    await expect(res.json()).resolves.toEqual({ reply: 'Here is a match.', products: [] });
  });

  it('rejects a non-JSON content type', async () => {
    const res = await POST(request(validBody, { 'content-type': 'text/plain' }));
    expect(res.status).toBe(415);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('rejects an oversized body before calling the provider', async () => {
    const res = await POST(request(JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(60_000) }] })));
    expect(res.status).toBe(413);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('rejects a last message that is not from the shopper', async () => {
    const res = await POST(request(JSON.stringify({ messages: [{ role: 'assistant', content: 'hello' }] })));
    expect(res.status).toBe(400);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('rejects an attempt to choose a model', async () => {
    const res = await POST(
      request(JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], model: 'gemini-pro' }))
    );
    expect(res.status).toBe(400);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('returns 503 when the advisor is not configured', async () => {
    state.configured = false;
    const res = await POST(request(validBody));
    expect(res.status).toBe(503);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('requires a session when AI_REQUIRE_AUTH is on', async () => {
    state.authRequired = true;
    const res = await POST(request(validBody));
    expect(res.status).toBe(401);
    expect(state.runCatalogAgent).not.toHaveBeenCalled();
  });

  it('rate limits a visitor after 20 questions', async () => {
    for (let i = 0; i < 20; i += 1) {
      const res = await POST(request(validBody));
      expect(res.status).toBe(200);
    }
    const blocked = await POST(request(validBody));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(state.runCatalogAgent).toHaveBeenCalledTimes(20);
  });

  it('hides provider errors and secrets', async () => {
    state.runCatalogAgent.mockRejectedValueOnce(
      new Error('provider failed with key AIzaSyABC1234567890abcdefghijklmnop')
    );
    const res = await POST(request(validBody));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain('AIzaSyABC1234567890abcdefghijklmnop');
    expect(text).not.toContain('provider failed');
    expect(text).not.toContain('stack');
  });
});
