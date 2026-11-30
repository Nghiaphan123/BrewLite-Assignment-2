/**
 * LoginDto — request body for POST /api/v1/auth/login.
 *
 * Validation rules:
 * - email: a valid email address (the only login identifier; names are not unique)
 * - password: string
 */
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
