import { ConfigService } from '@nestjs/config';

export const MIN_JWT_SECRET_LENGTH = 32;

/** Returns JWT_SECRET, or throws so the backend refuses to start without a usable secret. */
export function readJwtSecret(configService: ConfigService): string {
  const secret = configService.get<string>('JWT_SECRET');
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET is missing, empty or shorter than ${MIN_JWT_SECRET_LENGTH} characters. ` +
        'Set JWT_SECRET in apps/backend/.env to a random value, for example the output of `openssl rand -hex 32`.',
    );
  }
  return secret;
}
