import { describe, expect, it, vi } from 'vitest';
import { LeaveGuard } from '../../src/presentation/lifecycle/LeaveGuard';

const unload = (): Event => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e;
};

describe('LeaveGuard', () => {
  it('lets the page go when nothing is recording', () => {
    const guard = new LeaveGuard();
    expect(guard.confirmLeave('Stop?', () => false)).toBe(true);
    expect(unload().defaultPrevented).toBe(false);
  });

  it('asks before leaving while busy and blocks unload', () => {
    const guard = new LeaveGuard();
    guard.setBusy(true);
    const asked: string[] = [];
    expect(
      guard.confirmLeave('Stop and save?', (m) => {
        asked.push(m);
        return false;
      }),
    ).toBe(false);
    expect(asked).toEqual(['Stop and save?']);
    expect(unload().defaultPrevented).toBe(true);
    guard.setBusy(false);
    expect(unload().defaultPrevented).toBe(false);
  });

  it('drops the unload listener on dispose', () => {
    const guard = new LeaveGuard();
    guard.setBusy(true);
    guard.dispose();
    expect(unload().defaultPrevented).toBe(false);
  });

  it('listens once however often it is told it is busy', () => {
    const target = new EventTarget() as Window;
    const add = vi.spyOn(target, 'addEventListener');
    const remove = vi.spyOn(target, 'removeEventListener');
    const guard = new LeaveGuard(target);

    guard.setBusy(false);
    guard.setBusy(true);
    guard.setBusy(true);
    expect([guard.busy, add.mock.calls.length, remove.mock.calls.length]).toEqual([true, 1, 0]);

    guard.setBusy(false);
    guard.setBusy(false);
    expect([guard.busy, add.mock.calls.length, remove.mock.calls.length]).toEqual([false, 1, 1]);
  });
});
