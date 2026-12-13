import { describe, expect, it } from 'vitest';
import { GoogleOAuthClientImpl } from '../src/auth/google.client';

describe('cliente de Google', () => {
  const config = {
    clientId: 'cliente-ficticio',
    clientSecret: 'secreto-ficticio',
    allowedDomain: 'face.unt.edu.ar',
    redirectUri: 'http://localhost:4200/api/v1/auth/google/callback',
  };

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
    expect(url.searchParams.get('hd')).toBe('face.unt.edu.ar');
    expect(url.searchParams.get('prompt')).toBe('select_account');
  });
});
