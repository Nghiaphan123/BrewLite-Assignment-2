import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class RecipeItemDto {
  @IsUUID()
  ingredientId!: string;

  /** Amount for one size S cup, in the ingredient's unit. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  amount!: number;
}

/** Body of PUT /admin/products/:id/recipe: the drink's whole recipe, replacing the old one. */
export class UpdateRecipeDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => RecipeItemDto)
  items!: RecipeItemDto[];
}
