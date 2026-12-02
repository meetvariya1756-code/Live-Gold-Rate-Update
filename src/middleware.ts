import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySessionToken } from '@/lib/session';

const PUBLIC = [
  '/login',
  '/admin/login',
  '/api/auth/login',
  '/api/auth/shopify',
  '/api/auth/shopify-direct',
  '/api/auth/callback',
  '/api/webhooks/',
  '/api/cron/',
  '/api/public/',
  '/uploads/',
  '/embed.js',
  '/privacy',
];

function getPublicBaseUrl(req: NextRequest): string {
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0].trim();
  const host = req.headers.get('host')?.split(',')[0].trim();
  const incomingHost = (fwdHost || host || '').toLowerCase();

  if (incomingHost.includes('live-gold-feed.vennerwp.com')) {
    return 'https://live-gold-feed.vennerwp.com';
  }

  const isLocalHost =
    !incomingHost ||
    incomingHost.startsWith('localhost') ||
    incomingHost.startsWith('127.0.0.1') ||
    incomingHost.startsWith('0.0.0.0');

  if (!isLocalHost) {
    const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || 'https';
    return `${proto}://${incomingHost}`;
  }

  // In production behind a reverse proxy (e.g. localhost:3088), use SHOPIFY_APP_URL
  const envUrl = process.env.SHOPIFY_APP_URL?.trim().replace(/\/$/, '');
  if (
    process.env.NODE_ENV === 'production' &&
    envUrl &&
    !envUrl.includes('0.0.0.0') &&
    !envUrl.includes('trycloudflare.com')
  ) {
    return envUrl;
  }

  return req.nextUrl.origin.replace('0.0.0.0', 'localhost');
}

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();

  const baseUrl = getPublicBaseUrl(req);

  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    // Restrict admin routes to admin role only
    if (pathname.startsWith('/admin') || pathname.startsWith('/api/admin')) {
      if (session.role !== 'admin') {
        if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
        return NextResponse.redirect(new URL('/', baseUrl));
      }
    }
    return NextResponse.next();
  }

  // If request contains Shopify 'shop' parameter, seamlessly authenticate without login prompt
  const shop = searchParams.get('shop');
  const isAuthed = searchParams.get('authed') === '1';
  if (shop && !pathname.startsWith('/api/') && !pathname.startsWith('/stores/') && !isAuthed) {
    const directAuthUrl = new URL('/api/auth/shopify-direct', baseUrl);
    searchParams.forEach((val, key) => directAuthUrl.searchParams.set(key, val));
    return NextResponse.redirect(directAuthUrl);
  }

  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const loginUrl = new URL(pathname.startsWith('/admin') ? '/admin/login' : '/login', baseUrl);
  if (!pathname.startsWith('/admin')) {
    loginUrl.searchParams.set('next', pathname);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };