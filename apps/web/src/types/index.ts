export type SizeOption = 'S' | 'M' | 'L';

export interface Topping {
  id: string;
  name: string;
  price: number;
  stock?: number;
  active?: boolean;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  /** Always present in GET /products; ProductCard (features/menu) requires it. */
  imageUrl: string;
  description?: string;
  stock?: number;
  /** Chỉ có ở GET /products/:id. */
  toppings?: Topping[];
  /**
   * Công thức kèm tồn kho nguyên liệu hiện tại (GET /products, /products/:id, /cart).
   * Web dùng để giả lập trừ nguyên liệu cho cả giỏ (features/product/ingredients.ts).
   */
  recipe?: RecipeLine[];
}

/** Đơn vị đếm nguyên liệu: gam, mililit hoặc cái. Tồn kho và công thức là số nguyên theo đơn vị này. */
export type IngredientUnit = 'GRAM' | 'MILLILITER' | 'PIECE';

/** Nguyên liệu quán mua về để pha chế (GET /admin/ingredients). */
export interface Ingredient {
  id: string;
  name: string;
  unit: IngredientUnit;
  stock: number;
  lowStockThreshold: number;
  /** Tồn kho đã xuống tới ngưỡng cảnh báo. */
  lowStock: boolean;
  /** Số món đang dùng nguyên liệu này trong công thức. */
  usedInProducts: number;
}

/** Một dòng công thức: lượng nguyên liệu cho một ly size S. */
export interface RecipeLine {
  ingredientId: string;
  name: string;
  unit: IngredientUnit;
  amount: number;
  ingredientStock: number;
}

/** Món ở trang admin: kèm công thức và số ly size S còn pha được (GET /admin/products). */
export interface AdminProduct {
  id: string;
  name: string;
  price: number;
  imageUrl: string;
  stock: number;
  recipe: RecipeLine[];
}

/** Một phiếu nhập hàng (GET /admin/ingredient-receipts). */
export interface IngredientReceipt {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: IngredientUnit;
  quantity: number;
  cost: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface Promotion {
  id?: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minOrderTotal: number;
  validFrom?: string;
  validTo?: string;
  active?: boolean;
  usageLimit?: number | null;
  usedCount?: number;
}

export interface CartItem {
  cartItemId: string; // kết hợp productId + size + toppings
  product: Product;
  size: SizeOption;
  toppings: Topping[];
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface User {
  id: string;
  name?: string;
  email: string;
  role?: 'ADMIN' | 'CUSTOMER' | string;
  /** Chỉ có trong danh sách người dùng của admin: true khi tài khoản đang bị khoá. */
  blocked?: boolean;
  loyaltyPoints?: number;
  createdAt?: string;
  _count?: {
    orders: number;
  };
}

export type OrderStatus =
  | 'PENDING'
  | 'PAID'
  | 'PAYMENT_FAILED'
  | 'PREPARING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED';

export interface Order {
  id: string;
  code?: string;
  userId?: string;
  user?: {
    id: string;
    name: string;
    email: string;
  };
  status: OrderStatus;
  subtotal?: number;
  total: number;
  discountAmount?: number;
  promoCode?: string | null;
  createdAt: string;
  updatedAt?: string;
  /** Chỉ có ở GET /orders/:code: lần thanh toán thành công gần nhất, hoặc null nếu chưa trả tiền. */
  payment?: {
    method: 'WALLET' | 'CARD';
    paidAt: string;
    loyaltyPointsEarned: number;
  } | null;
  /** Có khi đơn đã thanh toán rồi bị hủy: tiền đã hoàn lại cho khách. */
  refund?: {
    method: 'WALLET' | 'CARD';
    amount: number;
    refundedAt: string;
  } | null;
  items?: Array<{
    id?: string;
    productId: string;
    productName?: string;
    name?: string;
    imageUrl?: string;
    size: SizeOption;
    qty: number;
    unitPrice?: number;
    lineTotal: number;
    toppings?: Array<{
      id?: string;
      name?: string;
      unitPrice?: number;
    }>;
  }>;
}
