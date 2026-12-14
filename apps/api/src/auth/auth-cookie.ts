import { Response } from 'express';

const base = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/v1',
};

export function setSessionCookie(response: Response, token: string): void {
  response.cookie('vv_session', token, { ...base, maxAge: 8 * 60 * 60 * 1000 });
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie('vv_session', base);
}
