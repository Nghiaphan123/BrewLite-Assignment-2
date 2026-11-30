/**
 * jwtSecret — the one place that reads JWT_SECRET.
 *
 * Why it exists:
 * - Signing (AuthService) and verifying (JwtAuthGuard, JwtModule) must use the
 *   same key. Reading it in one function keeps them in step.
 * - There is no fallback value. A fallback such as "dev-secret-change-me" is
 *   public in the repository, so anyone could sign a token for any user,
 *   including an admin, whenever the variable was forgotten. Missing or short
 *   secrets stop the API instead.
 */

export const MIN_JWT_SECRET_LENGTH = 32;

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set to at least ${MIN_JWT_SECRET_LENGTH} characters (see .env.example)`,
    );
  }
  return secret;
}
