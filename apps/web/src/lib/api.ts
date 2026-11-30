import {
  AdminProduct,
  Ingredient,
  IngredientReceipt,
  IngredientUnit,
  Order,
  OrderStatus,
  Product,
  Promotion,
  SizeOption,
  Topping,
  User,
} from '@/types';
import { ApiError, apiFetch, getApiErrorMessage } from '@/lib/api-errors';
import { useAuthStore } from '@/store/auth.store';

const configuredApiUrl = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1'
).replace(/\/+$/, '');
export const API_BASE_URL = configuredApiUrl.endsWith('/api/v1')
  ? configuredApiUrl
  : `${configuredApiUrl}/api/v1`;

function getAuthHeaders(): HeadersInit {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('brewlite_token')
      : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Admin vừa khoá tài khoản: token cũ không còn dùng được, nên xoá phiên đăng nhập trên máy.
    if (data?.code === 'ACCOUNT_BLOCKED') {
      useAuthStore.getState().logout();
    }
    throw new ApiError(getApiErrorMessage(res.status, data), res.status);
  }
  // Hỗ trợ cả trường hợp backend trả trực tiếp data hoặc bọc trong { data: ... }
  return (data?.data !== undefined ? data.data : data) as T;
}

export type ServerCart = {
  items: Array<{
    productId: string;
    size: SizeOption;
    qty: number;
    toppingIds: string[];
    toppings: Topping[];
    product: Product;
  }>;
  promoCode: string;
  promotion: Promotion | null;
};

type ListResponse<T> = { items: T[]; total: number };
/** API hiện trả danh sách theo dạng { items, total }; vẫn hỗ trợ mảng cũ để tương thích. */
function getListItems<T>(
  result: ListResponse<T> | T[],
  resourceName: string,
): T[] {
  if (Array.isArray(result)) {
    return result;
  }

  if (result && Array.isArray(result.items)) {
    return result.items;
  }

  throw new Error(`Dữ liệu ${resourceName} từ máy chủ không đúng định dạng.`);
}

export const apiClient = {
  // [Task 2 & 3] GET /products
  async getProducts(): Promise<Product[]> {
    const res = await apiFetch(`${API_BASE_URL}/products`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    const result = await handleResponse<ListResponse<Product> | Product[]>(res);
    return getListItems(result, 'sản phẩm');
  },

  // [Task 2 & 4] GET /products/:id
  async getProductById(id: string): Promise<Product> {
    const res = await apiFetch(`${API_BASE_URL}/products/${id}`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Product>(res);
  },

  // [Task 7] POST /auth/register
  // API chỉ trả { user }, không có token: người dùng phải đăng nhập sau khi đăng ký.
  // API bắt buộc name (2–80 ký tự, RegisterDto); form đăng ký có ô "Họ và tên" riêng.
  async register(payload: { name: string; email: string; password: string }): Promise<{
    user?: User;
  }> {
    const res = await apiFetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<{ user?: User }>(res);
  },

  // [Task 7] POST /auth/login
  async login(payload: { email: string; password: string }): Promise<{
    accessToken: string;
    user?: User;
  }> {
    const res = await apiFetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{
      accessToken?: string;
      access_token?: string;
      token?: string;
      user?: User;
    }>(res);
    return {
      accessToken: result.accessToken || result.access_token || result.token || '',
      user: result.user,
    };
  },

  // [Task 6 & 10] POST /orders (Bảo vệ bởi JwtAuthGuard)
  async createOrder(payload: {
    items: Array<{ productId: string; size: SizeOption; qty: number; toppingIds: string[] }>;
    promoCode?: string;
  }): Promise<Order> {
    const res = await apiFetch(`${API_BASE_URL}/orders`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<Order>(res);
  },

  // [Task 8 & 10] POST /payments kèm Idempotency-Key
  async payOrder(
    payload: {
      orderId: string;
      method: 'WALLET' | 'CARD';
      amount?: number;
      simulateFailure?: boolean;
    },
    idempotencyKey: string
  ): Promise<{ status: 'PAID' | 'PAYMENT_FAILED'; orderId: string; loyaltyPointsEarned?: number }> {
    const res = await apiFetch(`${API_BASE_URL}/payments`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        ...payload,
        idempotencyKey,
      }),
    });
    return handleResponse(res);
  },

  // [Task 9] GET /orders/me
  async getMyOrders(): Promise<Order[]> {
    const res = await apiFetch(`${API_BASE_URL}/orders/me`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    const result = await handleResponse<ListResponse<Order> | Order[]>(res);
    return getListItems(result, 'lịch sử đơn hàng');
  },

  // [Task 9] GET /orders/:code — chi tiết một đơn của chính mình, kèm điểm thưởng đã nhận.
  // Đơn không tồn tại và đơn của người khác đều trả 404 ORDER_NOT_FOUND (không lộ thông tin).
  async getOrderByCode(code: string): Promise<Order> {
    const res = await apiFetch(`${API_BASE_URL}/orders/${encodeURIComponent(code)}`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Order>(res);
  },

  // POST /orders/:code/cancel — khách tự hủy đơn của mình (hoàn tiền nếu đã thanh toán).
  // Chỉ được khi đơn còn PENDING / PAYMENT_FAILED / PAID; quán đã pha thì API trả 409.
  async cancelMyOrder(code: string): Promise<Order> {
    const res = await apiFetch(`${API_BASE_URL}/orders/${encodeURIComponent(code)}/cancel`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse<Order>(res);
  },

  // POST /promotions/validate — kiểm tra mã, không tính lượt dùng
  async validatePromotion(code: string, subtotal: number): Promise<Promotion & { discountAmount: number }> {
    const res = await apiFetch(`${API_BASE_URL}/promotions/validate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ code, subtotal }),
    });
    return handleResponse(res);
  },

  // GET /cart
  async getCart(): Promise<ServerCart> {
    const res = await apiFetch(`${API_BASE_URL}/cart`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<ServerCart>(res);
  },

  // PUT /cart — gửi nguyên giỏ, items rỗng là xóa giỏ
  async saveCart(payload: {
    items: Array<{ productId: string; size: SizeOption; qty: number; toppingIds: string[] }>;
    promoCode?: string;
  }): Promise<ServerCart> {
    const res = await apiFetch(`${API_BASE_URL}/cart`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<ServerCart>(res);
  },

  async getProfile(): Promise<User> {
    const res = await apiFetch(`${API_BASE_URL}/auth/me`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<User>(res);
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    const res = await apiFetch(`${API_BASE_URL}/auth/password`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<{ message: string }>(res);
  },

  // ---------------------------------------------------- Admin APIs
  /** Món kèm công thức và số ly còn pha được từ tồn kho nguyên liệu. */
  async getAdminProducts(): Promise<AdminProduct[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/products`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<AdminProduct[]>(res);
  },

  /** Thay toàn bộ công thức của một món (lượng cho một ly size S). */
  async updateAdminProductRecipe(
    id: string,
    items: Array<{ ingredientId: string; amount: number }>,
  ): Promise<AdminProduct> {
    const res = await apiFetch(`${API_BASE_URL}/admin/products/${id}/recipe`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ items }),
    });
    return handleResponse<AdminProduct>(res);
  },

  async getAdminIngredients(): Promise<Ingredient[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/ingredients`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Ingredient[]>(res);
  },

  async createAdminIngredient(payload: {
    name: string;
    unit: IngredientUnit;
    stock?: number;
    lowStockThreshold?: number;
  }): Promise<Ingredient> {
    const res = await apiFetch(`${API_BASE_URL}/admin/ingredients`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<Ingredient>(res);
  },

  /** Kiểm kê (đặt lại số tồn) và / hoặc đổi ngưỡng cảnh báo. */
  async updateAdminIngredient(
    id: string,
    payload: { stock?: number; lowStockThreshold?: number },
  ): Promise<Ingredient> {
    const res = await apiFetch(`${API_BASE_URL}/admin/ingredients/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<Ingredient>(res);
  },

  /** Nhập hàng: cộng thêm vào tồn kho và lưu phiếu nhập. */
  async receiveAdminIngredient(
    id: string,
    payload: { quantity: number; cost?: number; note?: string },
  ): Promise<{ receipt: IngredientReceipt; ingredient: Ingredient }> {
    const res = await apiFetch(`${API_BASE_URL}/admin/ingredients/${id}/receipts`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<{ receipt: IngredientReceipt; ingredient: Ingredient }>(res);
  },

  async getAdminIngredientReceipts(): Promise<IngredientReceipt[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/ingredient-receipts`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<IngredientReceipt[]>(res);
  },

  async getAdminToppings(): Promise<Topping[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/toppings`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Topping[]>(res);
  },

  async updateAdminToppingStock(id: string, stock: number): Promise<Topping> {
    const res = await apiFetch(`${API_BASE_URL}/admin/toppings/${id}/stock`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ stock }),
    });
    return handleResponse<Topping>(res);
  },

  async updateAdminToppingPrice(id: string, price: number): Promise<Topping> {
    const res = await apiFetch(`${API_BASE_URL}/admin/toppings/${id}/price`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ price }),
    });
    return handleResponse<Topping>(res);
  },

  async setAdminUserBlocked(id: string, blocked: boolean): Promise<User> {
    const res = await apiFetch(`${API_BASE_URL}/admin/users/${id}/block`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ blocked }),
    });
    return handleResponse<User>(res);
  },

  async setAdminPromotionActive(id: string, active: boolean): Promise<Promotion> {
    const res = await apiFetch(`${API_BASE_URL}/admin/promotions/${id}/active`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ active }),
    });
    return handleResponse<Promotion>(res);
  },

  async getAdminUsers(): Promise<User[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/users`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<User[]>(res);
  },

  async getAdminPromotions(): Promise<Promotion[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/promotions`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Promotion[]>(res);
  },

  async createAdminPromotion(payload: {
    code: string;
    type: 'PERCENT' | 'FIXED';
    value: number;
    minOrderTotal?: number;
    validFrom?: string;
    validTo: string;
    active?: boolean;
    usageLimit?: number | null;
  }): Promise<Promotion> {
    const res = await apiFetch(`${API_BASE_URL}/admin/promotions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return handleResponse<Promotion>(res);
  },

  async getAdminOrders(): Promise<Order[]> {
    const res = await apiFetch(`${API_BASE_URL}/admin/orders`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    return handleResponse<Order[]>(res);
  },

  async updateAdminOrderStatus(
    id: string,
    status: OrderStatus,
  ): Promise<{ id: string; status: OrderStatus }> {
    const res = await apiFetch(`${API_BASE_URL}/admin/orders/${id}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    return handleResponse<{ id: string; status: OrderStatus }>(res);
  },
};