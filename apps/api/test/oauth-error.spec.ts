import { describe, expect, it } from 'vitest';
import { resumenErrorGoogle } from '../src/auth/oauth.service';

describe('resumen de errores OAuth', () => {
  it('extrae solo el código y la descripción de la respuesta de Google', () => {
    expect(resumenErrorGoogle({
      response: { data: { error: 'invalid_grant', error_description: 'Bad Request' } },
    })).toBe('invalid_grant: Bad Request');
  });

  it('no expone datos cuando el error no tiene respuesta estructurada', () => {
    expect(resumenErrorGoogle(new Error('fallo interno'))).toBe('fallo interno');
  });
});
