export type NativePlatformInfo = {
  platform: 'android';
  appVersion: string;
  shellVersion: string;
  sdk: number;
};

type NativeReply<T> = { ok: true; result: T } | { ok: false; error: string };
type NativeHost = {
  postMessage: (message: string) => void;
  addEventListener: (type: 'message', listener: (event: MessageEvent<string>) => void) => void;
  removeEventListener?: (type: 'message', listener: (event: MessageEvent<string>) => void) => void;
};

declare global {
  interface Window { SiftNative?: NativeHost }
}

const pending = new Map<string, { resolve: (value: NativeReply<unknown>) => void; timer: number }>();
let messageListenerHost: NativeHost | undefined;
let nextId = 0;

function receiveMessage(event: MessageEvent<string>) {
  if (typeof event.data !== 'string' || event.data.length > 8192) return;
  let message: { id?: unknown; ok?: unknown; result?: unknown; error?: unknown };
  try { message = JSON.parse(event.data); } catch { return; }
  if (typeof message.id !== 'string') return;
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  window.clearTimeout(request.timer);
  request.resolve(message.ok === true
    ? { ok: true, result: message.result }
    : { ok: false, error: typeof message.error === 'string' ? message.error : 'native_request_failed' });
}

function attachListener(host: NativeHost) {
  if (messageListenerHost === host) return;
  messageListenerHost?.removeEventListener?.('message', receiveMessage);
  host.addEventListener('message', receiveMessage);
  messageListenerHost = host;
}

export function isNativeShell(): boolean { return typeof window.SiftNative?.postMessage === 'function'; }

export function requestNative<T>(method: string, params: Record<string, unknown> = {}, timeoutMs = 8000): Promise<NativeReply<T> | null> {
  const host = window.SiftNative;
  if (!host) return Promise.resolve(null);
  attachListener(host);
  const id = `web-${Date.now().toString(36)}-${(++nextId).toString(36)}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: 'native_timeout' });
    }, Math.min(Math.max(timeoutMs, 500), 15000));
    pending.set(id, { resolve: resolve as (value: NativeReply<unknown>) => void, timer });
    try { host.postMessage(JSON.stringify({ id, method, params })); }
    catch {
      window.clearTimeout(timer);
      pending.delete(id);
      resolve({ ok: false, error: 'native_unavailable' });
    }
  });
}

export async function getNativePlatformInfo(): Promise<NativePlatformInfo | null> {
  const response = await requestNative<NativePlatformInfo>('getPlatformInfo');
  return response?.ok ? response.result : null;
}

export async function getNativeNotificationPermission(): Promise<boolean | null> {
  const response = await requestNative<{ granted: boolean }>('getNotificationPermissionStatus');
  return response?.ok ? response.result.granted : null;
}

export async function requestNativeNotificationPermission(): Promise<boolean | null> {
  const response = await requestNative<{ granted: boolean }>('requestNotificationPermission', {}, 15000);
  return response?.ok ? response.result.granted : null;
}

export async function openNativeExternalUrl(url: string): Promise<boolean> {
  const response = await requestNative<{ opened: boolean }>('openExternalUrl', { url });
  return response?.ok ? response.result.opened : false;
}
