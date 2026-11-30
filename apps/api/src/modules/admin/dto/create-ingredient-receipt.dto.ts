import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MAX_INGREDIENT_AMOUNT } from './create-ingredient.dto.js';

/** Body of POST /admin/ingredients/:id/receipts: a goods receipt (phiếu nhập hàng). */
export class CreateIngredientReceiptDto {
  /** Amount received, in the ingredient's unit. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_INGREDIENT_AMOUNT)
  quantity!: number;

  /** Total paid, whole VND. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  cost?: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  note?: string;
}
