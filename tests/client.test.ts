import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../src/main/net/client';

/** 主进程 fetch 客户端：错误映射 / Bearer 头 / 401 回调（服务端行为契约的客户端侧） */
const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const stubFetch = (
  impl: (input: string, init?: RequestInit) => Promise<Response> | Response,
) => {
  const fn = vi.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ApiClient 错误映射', () => {
  it('服务端错误体 → ApiError 携带 code/status/中文 message', async () => {
    stubFetch(() =>
      jsonResponse(400, { code: 'invalid', message: '用户名需 3-32 位' }),
    );
    const c = new ApiClient('http://x/');
    await expect(c.login('a', 'b')).rejects.toSatisfy((e: unknown) => {
      const err = e as ApiError;
      return (
        err instanceof ApiError &&
        err.status === 400 &&
        err.code === 'invalid' &&
        err.message === '用户名需 3-32 位'
      );
    });
  });

  it('网络异常 → code=network 的中文错误', async () => {
    stubFetch(() => Promise.reject(new Error('ECONNREFUSED')));
    const c = new ApiClient('http://x');
    const err = (await c.login('a', 'b').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('network');
    expect(err.message).toContain('无法连接服务器');
  });

  it('非 JSON 响应体（反代错误页）不炸，按状态报错', async () => {
    stubFetch(() => new Response('<html>502</html>', { status: 502 }));
    const c = new ApiClient('http://x');
    const err = (await c.me().catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(502);
  });
});

describe('ApiClient 请求头与响应', () => {
  it('登录成功返回 token；后续请求带 Bearer 头', async () => {
    const fn = stubFetch((input: string, init?: RequestInit) => {
      if (String(input).endsWith('/api/auth/login'))
        return jsonResponse(200, { token: 'abc', user: { id: 1 } });
      const h = init!.headers as Record<string, string>;
      expect(h.Authorization).toBe('Bearer abc');
      return jsonResponse(200, { id: 1 });
    });
    const c = new ApiClient('http://x');
    const { token } = await c.login('u', 'p');
    expect(token).toBe('abc');
    c.setToken(token); // 装配层语义：登录后由调用方设置
    await c.me();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('401 触发 onUnauthorized 回调一次', async () => {
    stubFetch(() =>
      jsonResponse(401, { code: 'unauthorized', message: '登录已失效' }),
    );
    const c = new ApiClient('http://x');
    const cb = vi.fn();
    c.onUnauthorized(cb);
    await expect(c.me()).rejects.toBeInstanceOf(ApiError);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('204 无体返回 undefined', async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    const c = new ApiClient('http://x');
    await expect(c.logout()).resolves.toBeUndefined();
  });
});

describe('ApiClient URL 组装', () => {
  it('baseUrl 尾斜杠安全；列表查询带 scope', async () => {
    const fn = stubFetch(() => jsonResponse(200, []));
    const c = new ApiClient('http://x///');
    await c.listTasks(7, 'mine');
    expect(fn.mock.calls[0][0]).toBe(
      'http://x/api/projects/7/tasks?scope=mine',
    );
    await c.listTasks(7, 'all', true);
    expect(fn.mock.calls[1][0]).toBe(
      'http://x/api/projects/7/tasks?scope=all&archived=1',
    );
  });
});
