import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Max, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { IngredientUnit } from '../../../generated/prisma/enums.js';

/** Largest stock, threshold or receipt amount an admin may enter (10 tonnes / 10,000 litres / pieces). */
export const MAX_INGREDIENT_AMOUNT = 10_000_000;

/** Body of POST /admin/ingredients: a new ingredient the shop buys. */
export class CreateIngredientDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsEnum(IngredientUnit)
  unit!: IngredientUnit;

  /** Opening stock, in `unit`. Defaults to 0; later stock comes from receipts. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_INGREDIENT_AMOUNT)
  stock?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_INGREDIENT_AMOUNT)
  lowStockThreshold?: number;
}
