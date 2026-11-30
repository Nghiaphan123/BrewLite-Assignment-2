/**
 * AuthModule — wiring for the auth feature.
 *
 * Why it exists:
 * - Declares AuthController and AuthService so Nest can construct them.
 * - Exports AuthService so other modules (e.g., JwtAuthGuard) can inject it.
 */
import { Module, Global } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService, jwtExpiresIn } from './auth.service.js';
import { PrismaService } from '../../common/prisma.service.js';
import { jwtSecret } from '../../common/jwt-secret.js';

@Global()
@Module({
  imports: [
    // registerAsync reads JWT_SECRET when the app starts, so a missing secret
    // stops startup with a clear error instead of failing at import time.
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: jwtSecret(),
        signOptions: { expiresIn: jwtExpiresIn() },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PrismaService],
  exports: [AuthService, JwtModule],
})
export class AuthModule { }