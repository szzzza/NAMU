import { fetchAuthenticatedApi } from '../utils/apiAuthClient';

export interface EntitySyncResponse {
  ok: boolean;
  error?: string;
  code?: string;
  [key: string]: any;
}

export async function callEntitySyncApi<T extends EntitySyncResponse = EntitySyncResponse>(
  action: string,
  payload: Record<string, any>
): Promise<T> {
  const res = await fetchAuthenticatedApi('/api/entity-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data?.ok) {
    const msg =
      data?.error ||
      data?.message ||
      (res.status === 403
        ? '해당 동기화 작업을 수행할 권한이 없습니다.'
        : `동기화 요청에 실패했습니다 (${res.status})`);
    const err = new Error(msg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }

  return data as T;
}
