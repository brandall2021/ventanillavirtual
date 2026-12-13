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

export class GoogleOAuthClientImpl implements GoogleOAuthClient {
  readonly enabled = true;
  private readonly oauth: OAuth2Client;

  constructor(private readonly config: GoogleConfig) {
    this.oauth = new OAuth2Client({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    });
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
    const { tokens } = await this.oauth.getToken({
      code,
      codeVerifier,
      redirect_uri: this.config.redirectUri,
    });
    if (!tokens.id_token) throw new Error('Google no devolvió ID token');
    const ticket = await this.oauth.verifyIdToken({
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
