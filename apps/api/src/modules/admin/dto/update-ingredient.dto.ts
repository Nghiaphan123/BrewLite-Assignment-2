import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { MAX_INGREDIENT_AMOUNT } from './create-ingredient.dto.js';

/**
 * Body of PATCH /admin/ingredients/:id. `stock` is a stock count (kiểm kê): it
 * replaces the amount in stock, for example after counting the shelf. Goods
 * that arrive go through POST /admin/ingredients/:id/receipts instead, which
 * adds to the stock and keeps a record.
 */
export class UpdateIngredientDto {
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
