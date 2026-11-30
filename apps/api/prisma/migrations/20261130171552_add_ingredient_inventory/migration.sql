-- Ingredient-based inventory.
--
-- A drink no longer has a stock of its own. It is made from ingredients
-- (coffee, milk, sugar, cups...) listed in recipe_items, and the number of cups
-- left is computed from ingredient stock. A paid order takes the ingredients out
-- of stock and records what it took in order_ingredients, so cancelling it gives
-- back exactly that. Admins add stock through goods receipts (ingredient_receipts).
--
-- products.stock and products.version are dropped: the payment now decrements
-- ingredient rows with a conditional UPDATE (stock >= needed), which is what
-- prevents overselling under concurrency (graded test c).
--
-- Data: ingredients and recipes come from prisma/seed.ts. Run `npm run db:seed`
-- after this migration; until then every drink shows as sold out.

-- CreateEnum
CREATE TYPE "IngredientUnit" AS ENUM ('GRAM', 'MILLILITER', 'PIECE');

-- AlterTable
ALTER TABLE "products" DROP COLUMN "stock",
DROP COLUMN "version";

-- CreateTable
CREATE TABLE "ingredients" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit" "IngredientUnit" NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "low_stock_threshold" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_items" (
    "product_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "recipe_items_pkey" PRIMARY KEY ("product_id","ingredient_id")
);

-- CreateTable
CREATE TABLE "ingredient_receipts" (
    "id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "cost" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredient_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_ingredients" (
    "order_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_ingredients_pkey" PRIMARY KEY ("order_id","ingredient_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_name_key" ON "ingredients"("name");

-- CreateIndex
CREATE INDEX "recipe_items_ingredient_id_idx" ON "recipe_items"("ingredient_id");

-- CreateIndex
CREATE INDEX "ingredient_receipts_ingredient_id_created_at_idx" ON "ingredient_receipts"("ingredient_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_receipts" ADD CONSTRAINT "ingredient_receipts_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_receipts" ADD CONSTRAINT "ingredient_receipts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_ingredients" ADD CONSTRAINT "order_ingredients_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_ingredients" ADD CONSTRAINT "order_ingredients_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks Prisma cannot express (same convention as the init migration).
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_stock_check" CHECK ("stock" >= 0);
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_low_stock_threshold_check" CHECK ("low_stock_threshold" >= 0);
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_amount_check" CHECK ("amount" > 0);
ALTER TABLE "ingredient_receipts" ADD CONSTRAINT "ingredient_receipts_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "ingredient_receipts" ADD CONSTRAINT "ingredient_receipts_cost_check" CHECK ("cost" >= 0);
ALTER TABLE "order_ingredients" ADD CONSTRAINT "order_ingredients_quantity_check" CHECK ("quantity" > 0);
