import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, call, callList, callOrder, callPayCheck } from '@/lib/client/http';

const answer = (body: string, status = 200, type = 'application/json') =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': type } })),
  );
afterEach(() => vi.unstubAllGlobals());

describe('answers from the server', () => {
  it('passes JSON through, whatever its shape', async () => {
    answer('{"ok":true}');
    expect(await call('/api/x')).toEqual({ ok: true });
    answer('[]');
    expect(await callList('/api/x')).toEqual([]);
  });
  it('a page sent in the server’s place is a failed request, not an empty answer', async () => {
    answer('<html>No internet</html>', 200, 'text/html');
    await expect(call('/api/x')).rejects.toBeInstanceOf(ApiError);
    answer('', 200);
    await expect(call('/api/x')).rejects.toMatchObject({ status: 502 });
  });
  it('a list that is not a list is a failed request', async () => {
    answer('{"status":"offline"}');
    await expect(callList('/api/x')).rejects.toMatchObject({ status: 502 });
    answer('null');
    await expect(callList('/api/x')).rejects.toBeInstanceOf(ApiError);
  });
  it('the server’s own errors keep their message and status', async () => {
    answer('{"error":"Staff PIN needed"}', 401);
    await expect(call('/api/x')).rejects.toMatchObject({ message: 'Staff PIN needed', status: 401 });
    answer('<html>Bad gateway</html>', 502, 'text/html');
    await expect(call('/api/x')).rejects.toMatchObject({ message: 'HTTP 502', status: 502 });
  });
  it('a stray page saying 404 or 401 is not "no such order" or "wrong PIN"', async () => {
    answer('<html>Not found</html>', 404, 'text/html');
    await expect(call('/api/x')).rejects.toMatchObject({ status: 502 });
    answer('<html>Sign in</html>', 401, 'text/html');
    await expect(call('/api/x')).rejects.toMatchObject({ status: 502 });
    answer('{"error":"Order not found"}', 404);
    await expect(call('/api/x')).rejects.toMatchObject({ status: 404, message: 'Order not found' });
  });
  it('an order must look like an order, or the kiosk could take a stray answer for "paid"', async () => {
    answer('{"id":"a1","status":"pending_payment","total":177}');
    expect(await callOrder('/api/x')).toMatchObject({ status: 'pending_payment' });
    for (const stray of ['{"status":"offline"}', '{}', '[]', 'null', '{"id":7,"status":"new"}']) {
      answer(stray);
      await expect(callOrder('/api/x'), stray).rejects.toMatchObject({ status: 502 });
    }
    answer('{"order":{"id":"a1","status":"new"},"state":"paid"}');
    expect(await callPayCheck('/api/x')).toMatchObject({ state: 'paid' });
    for (const stray of ['{"state":"paid"}', '{"order":{},"state":"paid"}', '{"order":{"id":"a","status":"new"}}']) {
      answer(stray);
      await expect(callPayCheck('/api/x'), stray).rejects.toBeInstanceOf(ApiError);
    }
  });
  it('says it the way a lost connection is said', async () => {
    answer('<html></html>', 200, 'text/html');
    await expect(call('/api/x')).rejects.toMatchObject({ message: 'No internet. Try again.' });
  });
});
