import { onRequestPost as handleCreateUser } from './functions/api/auth/create-user.js';
import { onRequestPost as handleResetPassword } from './functions/api/auth/reset-password.js';
import { onRequestPost as handleAssistantChat, onRequestOptions as handleAssistantChatOptions } from './functions/api/assistant/chat.js';
import { onRequestPost as handleAssistantIngest, onRequestOptions as handleAssistantIngestOptions } from './functions/api/assistant/ingest.js';

const SUPABASE_ORIGIN = 'https://subwcjqahjbgkdrocyoz.supabase.co';
const PROXY_PREFIX = '/sb-proxy';

/**
 * 將前端發往 /sb-proxy/* 的請求反向代理到 Supabase，
 * 解決部分地區直連 *.supabase.co 不穩定或逾時的問題。
 */
async function handleSupabaseProxy(request, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') || '*',
        'Access-Control-Max-Age': '86400'
      }
    });
  }

  const targetPath = url.pathname.slice(PROXY_PREFIX.length) || '/';
  const targetUrl = `${SUPABASE_ORIGIN}${targetPath}${url.search}`;

  const headers = new Headers(request.headers);
  // 移除會干擾跨站轉發的 Host 與 Cloudflare 內部標頭
  ['host', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-forwarded-proto', 'x-real-ip'].forEach((h) => {
    headers.delete(h);
  });

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstreamReq = new Request(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual'
  });

  const upstreamRes = await fetch(upstreamReq);
  const resHeaders = new Headers(upstreamRes.headers);
  resHeaders.set('Access-Control-Allow-Origin', '*');

  const location = resHeaders.get('location');
  if (location && location.startsWith(SUPABASE_ORIGIN)) {
    resHeaders.set('location', `${url.origin}${PROXY_PREFIX}${location.slice(SUPABASE_ORIGIN.length)}`);
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: resHeaders
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Supabase 反向代理路由
    if (url.pathname === PROXY_PREFIX || url.pathname.startsWith(`${PROXY_PREFIX}/`)) {
      return handleSupabaseProxy(request, url);
    }

    // API 路由分发
    if (url.pathname === '/api/assistant/chat') {
      if (request.method === 'OPTIONS') {
        return handleAssistantChatOptions();
      }
      return handleAssistantChat({ request, env, ctx });
    }

    if (url.pathname === '/api/assistant/ingest') {
      if (request.method === 'OPTIONS') {
        return handleAssistantIngestOptions();
      }
      return handleAssistantIngest({ request, env, ctx });
    }

    if (url.pathname === '/api/auth/create-user') {
      return handleCreateUser({ request, env, ctx });
    }

    if (url.pathname === '/api/auth/reset-password') {
      return handleResetPassword({ request, env, ctx });
    }

    // 静态资源文件直接交由 Cloudflare Assets 分发 (HTML, CSS, JS, PDF 等)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  }
};
