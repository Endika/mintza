import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  HttpClient,
  httpFailureOf,
  type HttpResponse,
} from '../../../src/infrastructure/http/HttpClient';
import { AppError } from '../../../src/shared/errors/AppError';
import type { Result } from '../../../src/shared/result/Result';

type Step = Response | Error | ((init: RequestInit) => Promise<Response>);

const json = (status: number, body = '{}'): Response => new Response(body, { status });

const script = (...steps: Step[]): ReturnType<typeof vi.fn> => {
  const queue = [...steps];
  const fetchStub = vi.fn((_url: string, init: RequestInit) => {
    const step = queue.shift();
    if (step === undefined) return Promise.reject(new Error('unscripted call'));
    if (step instanceof Error) return Promise.reject(step);
    return typeof step === 'function' ? step(init) : Promise.resolve(step);
  });
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
};

const initOf = (stub: ReturnType<typeof vi.fn>, call = 0): RequestInit =>
  (stub.mock.calls[call] as [string, RequestInit])[1];

const settled = async <T>(promise: Promise<T>): Promise<T> => {
  await vi.runAllTimersAsync();
  return promise;
};

const failure = <T>(result: Result<T, AppError>): AppError => {
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

const get = (
  overrides: { maxRetries?: number; timeoutMs?: number } = {},
): Promise<Result<HttpResponse, AppError>> =>
  new HttpClient().send({ url: 'https://example.test/x', method: 'GET', ...overrides });

describe('HttpClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('the request it builds', () => {
    it('passes the url, method and an abort signal', async () => {
      const stub = script(json(200));
      await get();
      expect(stub.mock.calls[0]?.[0]).toBe('https://example.test/x');
      expect(initOf(stub).method).toBe('GET');
      expect(initOf(stub).signal).toBeInstanceOf(AbortSignal);
    });

    it('adds headers and a body only when given', async () => {
      const stub = script(json(200), json(200), json(200), json(200));
      const http = new HttpClient();
      const base = { url: 'https://example.test/x', method: 'POST' } as const;
      await http.send({ ...base, headers: { a: 'b' }, body: 'text' });
      await http.send(base);
      await http.send({ ...base, body: null });
      await http.send({ ...base, body: '' });

      expect(initOf(stub, 0).headers).toEqual({ a: 'b' });
      expect(initOf(stub, 0).body).toBe('text');
      expect(Object.hasOwn(initOf(stub, 1), 'headers')).toBe(false);
      expect(Object.hasOwn(initOf(stub, 1), 'body')).toBe(false);
      expect(Object.hasOwn(initOf(stub, 2), 'body')).toBe(false);
      expect(initOf(stub, 3).body).toBe('');
    });
  });

  describe('a good answer', () => {
    it('hands back the status, headers and readers of the response', async () => {
      script(
        new Response('{"a":1}', { status: 201, headers: { 'x-id': '7' } }),
        json(200, 'plain'),
        json(200, 'bytes'),
      );
      const http = new HttpClient();
      const first = await http.send({ url: 'u', method: 'GET' });
      const second = await http.send({ url: 'u', method: 'GET' });
      const third = await http.send({ url: 'u', method: 'GET' });
      if (!first.ok || !second.ok || !third.ok) throw new Error('expected answers');
      expect(first.value.status).toBe(201);
      expect(first.value.headers.get('x-id')).toBe('7');
      expect(await first.value.json()).toEqual({ a: 1 });
      expect(await second.value.text()).toBe('plain');
      expect(await (await third.value.blob()).text()).toBe('bytes');
    });

    it('leaves no timer behind', async () => {
      script(json(200));
      await get();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('server errors', () => {
    it.each([500, 503])('retries a %i and returns the later success', async (status) => {
      const stub = script(json(status), json(200));
      const result = await settled(get());
      expect(result.ok).toBe(true);
      expect(stub).toHaveBeenCalledTimes(2);
    });

    it('stops after the retries and reports the last status with its body', async () => {
      const stub = script(json(500, 'a'), json(500, 'b'), json(502, 'last'));
      const error = failure(await settled(get()));
      expect(stub).toHaveBeenCalledTimes(3);
      expect(error.code).toBe('NETWORK_ERROR');
      expect(error.message).toBe('HTTP 502: last');
      expect(httpFailureOf(error)).toEqual({ status: 502, body: 'last' });
      expect(error.attempts).toEqual([]);
    });

    it('does not retry a client error', async () => {
      const stub = script(json(400, 'bad'));
      const error = failure(await settled(get()));
      expect(stub).toHaveBeenCalledTimes(1);
      expect(error.message).toBe('HTTP 400: bad');
      expect(error.code).toBe('NETWORK_ERROR');
    });

    it('does not retry a 5xx when retries are off', async () => {
      const stub = script(json(500, 'x'));
      failure(await settled(get({ maxRetries: 0 })));
      expect(stub).toHaveBeenCalledTimes(1);
    });

    it('keeps only the first 200 characters of the body in the message', async () => {
      script(json(400, 'x'.repeat(300)));
      const error = failure(await get());
      expect(error.message).toBe(`HTTP 400: ${'x'.repeat(200)}`);
      expect(httpFailureOf(error)?.body).toHaveLength(300);
    });

    it('reports an empty body when it cannot be read', async () => {
      const unreadable = json(404);
      vi.spyOn(unreadable, 'text').mockRejectedValue(new Error('boom'));
      script(unreadable);
      const error = failure(await get());
      expect(error.message).toBe('HTTP 404: ');
      expect(httpFailureOf(error)).toEqual({ status: 404, body: '' });
    });
  });

  describe('rejected keys', () => {
    it.each([401, 403])('reads a %i as an invalid key', async (status) => {
      script(json(status, 'denied'));
      const error = failure(await get());
      expect(error.code).toBe('API_KEY_INVALID');
      expect(error.message).toBe('Invalid or unauthorized API key');
      expect(error.attempts).toEqual([]);
      expect(httpFailureOf(error)).toEqual({ status, body: 'denied' });
    });

    it('does not read other 4xx as a key problem', async () => {
      script(json(404));
      const error = failure(await get());
      expect(error.code).toBe('NETWORK_ERROR');
      expect(error.attempts).toEqual([]);
    });
  });

  describe('network failures', () => {
    it('retries and reports a network error with its cause', async () => {
      const cause = new TypeError('Failed to fetch');
      const stub = script(cause, cause, cause);
      const error = failure(await settled(get()));
      expect(stub).toHaveBeenCalledTimes(3);
      expect(error.message).toBe('Network error');
      expect(error.code).toBe('NETWORK_ERROR');
      expect(error.reason).toBe('network');
      expect(error.cause).toBe(cause);
      expect(error.attempts).toEqual([]);
    });

    it('recovers when a retry gets through', async () => {
      script(new TypeError('x'), json(200));
      expect((await settled(get())).ok).toBe(true);
    });

    it('names an abort as a timeout', async () => {
      script(new DOMException('aborted', 'AbortError'));
      expect(failure(await get({ maxRetries: 0, timeoutMs: 1234 })).message).toBe(
        'Timeout after 1234ms',
      );
    });

    it.each([
      ['another DOMException', new DOMException('x', 'NetworkError')],
      ['an error merely named AbortError', Object.assign(new Error('x'), { name: 'AbortError' })],
    ])('does not name %s a timeout', async (_label, cause) => {
      script(cause);
      expect(failure(await get({ maxRetries: 0 })).message).toBe('Network error');
    });

    it('leaves no timer behind after a failure', async () => {
      script(new TypeError('x'));
      await get({ maxRetries: 0 });
      expect(vi.getTimerCount()).toBe(0);
    });

    it('reports an unknown failure when no attempt is allowed', async () => {
      const stub = script();
      const error = failure(await get({ maxRetries: -1 }));
      expect(stub).not.toHaveBeenCalled();
      expect(error.message).toBe('Unknown failure');
      expect(error.code).toBe('NETWORK_ERROR');
      expect(error.reason).toBe('unknown');
      expect(error.attempts).toEqual([]);
    });
  });

  describe('timeouts', () => {
    const hangingUntilAborted = (init: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });

    it('aborts a request that takes longer than 30 seconds by default', async () => {
      const stub = script(hangingUntilAborted);
      const pending = get({ maxRetries: 0 });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(initOf(stub).signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(initOf(stub).signal?.aborted).toBe(true);
      expect(failure(await pending).message).toBe('Timeout after 30000ms');
    });

    it('honours the timeout it is given', async () => {
      const stub = script(hangingUntilAborted);
      const pending = get({ maxRetries: 0, timeoutMs: 50 });
      await vi.advanceTimersByTimeAsync(50);
      expect(initOf(stub).signal?.aborted).toBe(true);
      failure(await pending);
    });
  });

  describe('backoff', () => {
    const delaysOf = (spy: MockInstance<typeof setTimeout>): number[] =>
      spy.mock.calls.map(([, ms]) => ms as number).filter((ms) => ms !== 99_999);

    it('waits 500 ms, then doubles, up to 5 seconds, and not after the last attempt', async () => {
      const setTimer = vi.spyOn(globalThis, 'setTimeout');
      script(...Array.from({ length: 6 }, () => new TypeError('x')));
      failure(await settled(get({ maxRetries: 5, timeoutMs: 99_999 })));
      expect(delaysOf(setTimer)).toEqual([500, 1000, 2000, 4000, 5000]);
    });

    it('does not retry before the wait is over', async () => {
      const stub = script(json(500), json(200));
      const pending = get();
      await vi.advanceTimersByTimeAsync(499);
      expect(stub).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(stub).toHaveBeenCalledTimes(2);
      await pending;
    });
  });
});

describe('httpFailureOf', () => {
  const withCause = (cause: unknown): AppError =>
    new AppError('NETWORK_ERROR', 'x', cause, [], 'unknown');

  it('reads the status and body an HTTP failure carries', () => {
    expect(httpFailureOf(withCause({ status: 500, body: 'oops', extra: 1 }))).toEqual({
      status: 500,
      body: 'oops',
    });
  });

  it.each([
    ['no cause', undefined],
    ['a null cause', null],
    ['a text cause', 'status'],
    ['an Error', new Error('x')],
    ['a string status', { status: '500', body: 'x' }],
    ['a missing status', { body: 'x' }],
    ['a missing body', { status: 500 }],
    ['a non-text body', { status: 500, body: 7 }],
  ])('finds nothing in %s', (_label, cause) => {
    expect(httpFailureOf(withCause(cause))).toBeUndefined();
  });
});
