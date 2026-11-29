import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  verifyOperatorCredentials,
} from '@/lib/auth';

const LoginSchema = z.object({
  email: z.string().email('Enter a valid operator email address.'),
  password: z.string().min(1, 'Password is required.'),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid login input.' },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;
    if (!verifyOperatorCredentials(email, password)) {
      return NextResponse.json(
        { error: 'Invalid operator credentials. Public sign-up is not open.' },
        { status: 401 }
      );
    }

    const token = createSessionToken(email);
    const response = NextResponse.json({ ok: true, redirectTo: '/dashboard' });
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 12,
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Unable to process sign-in request.' }, { status: 400 });
  }
}
