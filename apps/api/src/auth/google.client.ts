import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { GoogleConfig } from '../config/env';

export const GOOGLE_CONFIG = Symbol('GOOGLE_CONFIG');
export const GOOGLE_OAUTH_CLIENT = Symbol('GOOGLE_OAUTH_CLIENT');

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  hostedDomain: string | null;
}

export interface GoogleOAuthClient {
  readonly enabled: boolean;
  authorizationUrl(input: { state: string; codeChallenge: string }): string;
  exchange(code: string, codeVerifier: string): Promise<GoogleIdentity>;
}

// Seam mínimo para probar el intercambio sin llamar a Google.
export interface GoogleTokenApi {
  getToken(options: {
    code: string;
    codeVerifier?: string;
    redirect_uri?: string;
  }): Promise<{ tokens: { id_token?: string | null } }>;
  verifyIdToken(options: { idToken: string; audience: string }): Promise<{
    getPayload(): {
      sub?: string | null;
      email?: string | null;
      email_verified?: boolean | null;
      hd?: string | null;
    } | undefined;
  }>;
}

export class GoogleOAuthClientImpl implements GoogleOAuthClient {
  readonly enabled = true;
  private readonly oauth: OAuth2Client;
  private readonly tokenApi: GoogleTokenApi;

  constructor(
    private readonly config: GoogleConfig,
    tokenApi?: GoogleTokenApi,
  ) {
    this.oauth = new OAuth2Client({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    });
    this.tokenApi = tokenApi ?? this.oauth;
  }

  authorizationUrl(input: { state: string; codeChallenge: string }): string {
    return this.oauth.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      hd: this.config.allowedDomain,
      prompt: 'select_account',
    });
  }

  async exchange(code: string, codeVerifier: string): Promise<GoogleIdentity> {
    const { tokens } = await this.tokenApi.getToken({
      code,
      codeVerifier,
      redirect_uri: this.config.redirectUri,
    });
    if (!tokens.id_token) throw new Error('Google no devolvió ID token');
    const ticket = await this.tokenApi.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.clientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email) throw new Error('ID token incompleto');
    return {
      sub: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      hostedDomain: payload.hd ?? null,
    };
  }
}
