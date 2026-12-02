import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

type CookieToSet = {
  name: string;
  value: string;
  options?: CookieOptions;
};

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isAdminRoute = pathname.startsWith('/admin');
  const isLegacyAdminRoute = pathname.startsWith('/dashboard/revenue');
  const isSellerDashboardRoute = pathname.startsWith('/dashboard');

  // 1. Alihkan URL lama /dashboard/revenue ke rute terisolasi /admin/revenue
  if (isLegacyAdminRoute) {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/revenue';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // 2. Proteksi Ketat Dunia Admin (/admin/*)
  if (isAdminRoute) {
    if (!user) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('redirectTo', pathname);
      return NextResponse.redirect(url);
    }

    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const currentUserEmail = user.email?.trim().toLowerCase();

    // Jika bukan akun admin (Kingkong Bootcamp), alihkan ke dashboard penjual
    if (!adminEmail || currentUserEmail !== adminEmail) {
      const url = request.nextUrl.clone();
      url.pathname = '/dashboard';
      url.search = '';
      return NextResponse.redirect(url);
    }

    return supabaseResponse;
  }

  // 3. Proteksi Area Penjual (/dashboard/*)
  if (!user && isSellerDashboardRoute) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('redirectTo', pathname);
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
