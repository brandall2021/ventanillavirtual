import { describe, expect, it, vi } from 'vitest';
import { GoogleOAuthClientImpl } from '../src/auth/google.client';

describe('cliente de Google', () => {
  const config = {
    clientId: 'cliente-ficticio',
    clientSecret: 'secreto-ficticio',
    allowedDomain: 'example.invalid',
    redirectUri: 'http://localhost:4200/api/v1/auth/google/callback',
  };

  function fakeTokenApi(idToken: string | null | undefined, payload: Record<string, unknown> | undefined) {
    const getToken = vi.fn(async () => ({ tokens: { id_token: idToken } }));
    const verifyIdToken = vi.fn(async () => ({ getPayload: () => payload }));
    return { api: { getToken, verifyIdToken }, getToken, verifyIdToken };
  }

  it('arma la URL con PKCE, dominio sugerido y selección de cuenta', () => {
    const client = new GoogleOAuthClientImpl(config);
    const url = new URL(client.authorizationUrl({ state: 'estado', codeChallenge: 'desafio' }));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('client_id')).toBe('cliente-ficticio');
    expect(url.searchParams.get('redirect_uri')).toBe(config.redirectUri);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('state')).toBe('estado');
    expect(url.searchParams.get('code_challenge')).toBe('desafio');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('hd')).toBe('example.invalid');
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('access_type')).toBe('online');
  });

  it('intercambia el código y mapea la identidad verificada', async () => {
    const { api, getToken, verifyIdToken } = fakeTokenApi('id-token', {
      sub: 'sujeto-123',
      email: 'persona@example.invalid',
      email_verified: true,
      hd: 'example.invalid',
    });
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).resolves.toEqual({
      sub: 'sujeto-123',
      email: 'persona@example.invalid',
      emailVerified: true,
      hostedDomain: 'example.invalid',
    });
    expect(getToken).toHaveBeenCalledWith({
      code: 'codigo',
      codeVerifier: 'verificador',
      redirect_uri: config.redirectUri,
    });
    expect(verifyIdToken).toHaveBeenCalledWith({
      idToken: 'id-token',
      audience: config.clientId,
    });
  });

  it('rechaza una respuesta sin ID token', async () => {
    const { api, verifyIdToken } = fakeTokenApi(undefined, undefined);
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).rejects.toThrow('Google no devolvió ID token');
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it('rechaza un payload sin sub', async () => {
    const { api } = fakeTokenApi('id-token', { email: 'persona@example.invalid' });
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).rejects.toThrow('ID token incompleto');
  });

  it('rechaza un payload sin email', async () => {
    const { api } = fakeTokenApi('id-token', { sub: 'sujeto-123' });
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).rejects.toThrow('ID token incompleto');
  });

  it('no convierte email_verified falso en verdadero', async () => {
    const { api } = fakeTokenApi('id-token', {
      sub: 'sujeto-123',
      email: 'persona@example.invalid',
      email_verified: false,
    });
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).resolves.toMatchObject({ emailVerified: false });
  });

  it('mapea hd ausente a null', async () => {
    const { api } = fakeTokenApi('id-token', {
      sub: 'sujeto-123',
      email: 'persona@example.invalid',
      email_verified: true,
    });
    const client = new GoogleOAuthClientImpl(config, api);

    await expect(client.exchange('codigo', 'verificador')).resolves.toMatchObject({ hostedDomain: null });
  });
});
