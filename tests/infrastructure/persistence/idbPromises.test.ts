import { describe, expect, it } from 'vitest';
import {
  requestResult,
  transactionDone,
} from '../../../src/infrastructure/persistence/idbPromises';

interface FakeRequest {
  result?: unknown;
  error?: DOMException | null;
  onsuccess?: () => void;
  onerror?: () => void;
}

interface FakeTransaction {
  error?: DOMException | null;
  oncomplete?: () => void;
  onerror?: () => void;
}

const asRequest = (fake: FakeRequest): IDBRequest => fake as unknown as IDBRequest;
const asTransaction = (fake: FakeTransaction): IDBTransaction => fake as unknown as IDBTransaction;

describe('requestResult', () => {
  it('resolves with the result once the request succeeds', async () => {
    const fake: FakeRequest = {};
    const promise = requestResult(asRequest(fake));
    fake.result = 'the row';
    fake.onsuccess?.();
    expect(await promise).toBe('the row');
  });

  it('rejects with the error of the request', async () => {
    const fake: FakeRequest = {};
    const promise = requestResult(asRequest(fake));
    const error = new DOMException('boom', 'ConstraintError');
    fake.error = error;
    fake.onerror?.();
    await expect(promise).rejects.toBe(error);
  });

  it('rejects with a plain error when the request carries none', async () => {
    const fake: FakeRequest = { error: null };
    const promise = requestResult(asRequest(fake));
    fake.onerror?.();
    await expect(promise).rejects.toThrow('IndexedDB request failed');
  });
});

describe('transactionDone', () => {
  it('resolves once the transaction completes', async () => {
    const fake: FakeTransaction = {};
    const promise = transactionDone(asTransaction(fake));
    fake.oncomplete?.();
    await expect(promise).resolves.toBeUndefined();
  });

  it('rejects with the error of the transaction', async () => {
    const fake: FakeTransaction = {};
    const promise = transactionDone(asTransaction(fake));
    const error = new DOMException('boom', 'QuotaExceededError');
    fake.error = error;
    fake.onerror?.();
    await expect(promise).rejects.toBe(error);
  });

  it('rejects with a plain error when the transaction carries none', async () => {
    const fake: FakeTransaction = { error: null };
    const promise = transactionDone(asTransaction(fake));
    fake.onerror?.();
    await expect(promise).rejects.toThrow('IndexedDB transaction failed');
  });
});
