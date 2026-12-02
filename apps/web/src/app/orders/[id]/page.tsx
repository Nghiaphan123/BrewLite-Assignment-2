// apps/web/src/app/orders/[id]/page.tsx
'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { Order } from '@/types';
import { DetailLinesSkeleton } from '@/components/Skeleton';
import {
  STATUS_LABELS,
  canCustomerCancel,
  formatVnd,
  getOrderDiscount,
  isOrderStatus,
  isPaidStatus,
} from '@/features/orders/order-display';

const METHOD_LABELS = { WALLET: 'ví điện tử', CARD: 'thẻ ngân hàng' } as const;

function OrderOutcome({ showSuccess, showFailure }: { showSuccess: boolean; showFailure: boolean }) {
  if (showSuccess) {
    return (
      <>
        <div className="mx-auto flex h-14 w-14 animate-pop items-center justify-center rounded-full bg-emerald-100 text-3xl text-emerald-700">
          ✓
        </div>
        <h1 className="mt-4 text-center text-2xl font-bold text-stone-900">Đặt hàng thành công</h1>
        <p className="mt-2 text-center text-sm text-stone-600">Mời tới quầy lấy nước ☕</p>
      </>
    );
  }

  if (showFailure) {
    return (
      <>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-3xl text-red-700">
          !
        </div>
        <h1 className="mt-4 text-center text-2xl font-bold text-stone-900">Thanh toán chưa thành công</h1>
        <p className="mt-2 text-center text-sm text-stone-600">
          Giỏ hàng của bạn vẫn được giữ nguyên, bạn có thể thử thanh toán lại.
        </p>
      </>
    );
  }

  return <h1 className="text-xl font-bold text-stone-900">Chi tiết đơn hàng</h1>;
}

function OrderSummary({
  order,
  displayCode,
  discount,
}: {
  order: Order;
  displayCode: string;
  discount: number;
}) {
  return (
    <div className="mt-6 space-y-2 rounded-xl bg-stone-50 p-4 text-left text-sm">
      <p className="font-semibold text-stone-800" data-testid="confirm-order-id">
        Mã đơn: #{displayCode}
      </p>
      <p className="font-semibold text-emerald-700" data-testid="confirm-order-status">
        Trạng thái: {STATUS_LABELS[order.status] ?? order.status}
      </p>
      {order.createdAt && (
        <p className="text-stone-600">
          Thời gian: {new Date(order.createdAt).toLocaleString('vi-VN')}
        </p>
      )}
      {discount > 0 && (
        <p data-testid="order-discount" className="text-emerald-700">
          Giảm giá: −{formatVnd(discount)}
        </p>
      )}
      <p className="text-stone-800">
        Tổng tiền: <span className="font-bold">{formatVnd(order.total)}</span>
      </p>
      {order.refund && (
        <p data-testid="order-refund" className="font-medium text-emerald-700">
          Đã hoàn {formatVnd(order.refund.amount)} về {METHOD_LABELS[order.refund.method] ?? 'phương thức đã thanh toán'}
          {' '}lúc {new Date(order.refund.refundedAt).toLocaleString('vi-VN')}
        </p>
      )}
    </div>
  );
}

function CancellationFeedback({
  order,
  justCancelled,
  cancelError,
}: {
  order: Order;
  justCancelled: boolean;
  cancelError: string | null;
}) {
  return (
    <>
      {justCancelled && (
        <p role="status" data-testid="cancel-success" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {order.refund ? 'Đã hủy đơn và hoàn tiền cho bạn.' : 'Đã hủy đơn hàng.'}
        </p>
      )}
      {cancelError && (
        <p role="alert" data-testid="cancel-error" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {cancelError}
        </p>
      )}
    </>
  );
}

function CancelOrderAction({
  order,
  cancelling,
  onCancel,
}: {
  order: Order;
  cancelling: boolean;
  onCancel: () => void;
}) {
  if (!canCustomerCancel(order.status) || !order.code) return null;

  return (
    <div className="mt-4">
      <button
        type="button"
        data-testid="cancel-order-btn"
        onClick={onCancel}
        disabled={cancelling}
        className="w-full rounded-xl border border-red-300 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
      >
        {cancelling ? 'Đang hủy...' : order.status === 'PAID' ? 'Hủy đơn & hoàn tiền' : 'Hủy đơn'}
      </button>
      <p className="mt-1 text-center text-xs text-stone-500">
        Chỉ hủy được khi quán chưa bắt đầu pha chế.
      </p>
    </div>
  );
}

function OrderItems({ order }: { order: Order }) {
  if (!order.items || order.items.length === 0) {
    return <p className="mt-4 text-center text-sm text-stone-500">Không tìm thấy thông tin sản phẩm trong đơn hàng này</p>;
  }

  return (
    <div className="mt-4">
      <h2 className="mb-2 text-sm font-bold text-stone-900">Sản phẩm đã mua</h2>
      <div className="space-y-2">
        {order.items.map((item, idx) => (
          <div key={idx} className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 p-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">{item.name || item.productName || 'Sản phẩm'}</p>
              <p className="text-xs text-stone-500">Size: {item.size || 'M'} • Số lượng: {item.qty}</p>
              {item.toppings && item.toppings.length > 0 && (
                <p data-testid="order-item-toppings" className="text-xs text-stone-500">
                  Topping: {item.toppings.map((topping) => topping.name).join(', ')}
                </p>
              )}
            </div>
            <p className="shrink-0 font-bold text-stone-900">{Number(item.lineTotal || 0).toLocaleString('vi-VN')}₫</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function OrderConfirmationContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const orderId = String(params?.id || '');
  const statusParam = searchParams?.get('status');
  // Có ?status= nghĩa là vừa chuyển từ trang thanh toán sang (màn hình xác nhận).
  const fromCheckout = searchParams?.has('status') ?? false;

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [justCancelled, setJustCancelled] = useState(false);

  useEffect(() => {
    apiClient
      .getMyOrders()
      .then((orders) => {
        // URL dùng id của đơn; vẫn nhận mã đơn (BL-YYYY-NNNN) để link dạng mã cũng mở được.
        const found = orders.find((o) => String(o.id) === orderId || o.code === orderId);
        setOrder(found ?? null);
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : 'Không thể tải đơn hàng.');
      })
      .finally(() => setLoading(false));
  }, [orderId]);

  // Khách tự hủy đơn. Đơn đã thanh toán thì API hoàn tiền, trả lại điểm thưởng và lượt dùng mã giảm giá.
  const handleCancel = async () => {
    if (!order?.code) return;
    const question =
      order.status === 'PAID'
        ? `Hủy đơn #${order.code}? Bạn sẽ được hoàn ${formatVnd(order.total)} và điểm thưởng của đơn này sẽ bị trừ lại.`
        : `Hủy đơn #${order.code}?`;
    if (!window.confirm(question)) return;

    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await apiClient.cancelMyOrder(order.code);
      // Giữ các trường danh sách đã có (giảm giá...), lấy trạng thái và thông tin hoàn tiền mới từ server.
      setOrder((prev) => (prev ? { ...prev, ...updated } : updated));
      setJustCancelled(true);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Không thể hủy đơn hàng.');
      // Có thể quán vừa bắt đầu pha: tải lại để hiện đúng trạng thái hiện tại.
      apiClient
        .getMyOrders()
        .then((orders) => {
          const fresh = orders.find((o) => o.code === order.code);
          if (fresh) setOrder((prev) => (prev ? { ...prev, status: fresh.status } : fresh));
        })
        .catch(() => undefined);
    } finally {
      setCancelling(false);
    }
  };

  // Trạng thái lấy từ server là chuẩn. ?status= chỉ dùng khi server chưa trả về,
  // và chỉ khi nó là một trạng thái hợp lệ. Không bao giờ tự đoán là "Đã thanh toán".
  const status: Order['status'] | null =
    order?.status ?? (isOrderStatus(statusParam) ? statusParam : null);
  const notFound = !loading && !loadError && !order;
  const isPaid = isPaidStatus(status);
  const discount = order ? getOrderDiscount(order) : 0;
  const showSuccess = fromCheckout && !notFound && isPaid;
  const showFailure = fromCheckout && !notFound && status === 'PAYMENT_FAILED';
  const displayCode = order?.code || orderId;

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <div className="mb-4 text-left">
        <Link href="/profile" className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-900 hover:underline">
          ← Quay lại
        </Link>
      </div>
      <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <OrderOutcome showSuccess={showSuccess} showFailure={showFailure} />
        {loading && <DetailLinesSkeleton label="Đang tải chi tiết đơn hàng" />}

        {loadError && (
          <p
            role="alert"
            data-testid="order-load-error"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {loadError}
          </p>
        )}

        {notFound && (
          <div data-testid="order-not-found" className="mt-4 space-y-2 text-center">
            <p className="text-sm text-stone-500">Không tìm thấy đơn hàng này trong lịch sử của bạn.</p>
            <Link href="/orders" className="text-sm font-semibold text-emerald-900 hover:underline">
              Xem lịch sử đơn hàng
            </Link>
          </div>
        )}

        {order && (
          <>
            <OrderSummary order={order} displayCode={displayCode} discount={discount} />
            <CancellationFeedback
              order={order}
              justCancelled={justCancelled}
              cancelError={cancelError}
            />
            <CancelOrderAction
              order={order}
              cancelling={cancelling}
              onCancel={() => void handleCancel()}
            />
            <OrderItems order={order} />
          </>
        )}

        <Link
          href="/"
          className="mt-6 inline-block w-full rounded-xl bg-emerald-700 py-3 text-center font-semibold text-white hover:bg-emerald-800"
        >
          Về trang chủ
        </Link>
      </div>
    </main>
  );
}

export default function OrderConfirmationPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-8">
          <DetailLinesSkeleton label="Đang tải chi tiết đơn hàng" />
        </div>
      }
    >
      <OrderConfirmationContent />
    </React.Suspense>
  );
}
