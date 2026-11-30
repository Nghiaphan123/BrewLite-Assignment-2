import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import OrderConfirmationPage from '@/app/orders/[id]/page';
import { useAuthStore } from '@/store/auth.store';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useParams: () => ({ id: 'order-1' }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/orders/order-1',
}));

const paidOrder = {
  id: 'order-1',
  code: 'BL-2026-0001',
  status: 'PAID',
  total: 70200,
  discountAmount: 7800,
  createdAt: '2026-12-01T02:00:00.000Z',
  refund: null,
  items: [{ productId: 'p1', name: 'Cà phê sữa', size: 'M', qty: 2, lineTotal: 78000, toppings: [] }],
};

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response;
}

describe('Khách tự hủy đơn hàng', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().setAuth('fake-jwt-token', { id: 'u1', email: 'test@brewlite.vn' });
  });

  it('đơn đã thanh toán: nút "Hủy đơn & hoàn tiền"; xác nhận thì gọi API và hiện đã hoàn tiền', async () => {
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ items: [paidOrder], total: 1 }))
      .mockResolvedValueOnce(
        jsonResponse({
          ...paidOrder,
          status: 'CANCELLED',
          payment: null,
          refund: { method: 'WALLET', amount: 70200, refundedAt: '2026-12-01T03:00:00.000Z' },
        }),
      );
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<OrderConfirmationPage />);

    const button = await screen.findByTestId('cancel-order-btn');
    expect(button).toHaveTextContent('Hủy đơn & hoàn tiền');
    fireEvent.click(button);

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('hoàn 70.200₫'));
    await waitFor(() => expect(screen.getByTestId('confirm-order-status')).toHaveTextContent('Đã hủy'));
    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toMatch(/\/orders\/BL-2026-0001\/cancel$/);
    expect(init?.method).toBe('POST');
    expect(screen.getByTestId('cancel-success')).toHaveTextContent('Đã hủy đơn và hoàn tiền');
    expect(screen.getByTestId('order-refund')).toHaveTextContent('Đã hoàn 70.200₫ về ví điện tử');
    // Đơn đã hủy thì không còn nút hủy; giảm giá từ danh sách vẫn giữ.
    expect(screen.queryByTestId('cancel-order-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('order-discount')).toHaveTextContent('7.800');
  });

  it('bấm Hủy ở hộp xác nhận thì không gọi API', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ items: [paidOrder], total: 1 }));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<OrderConfirmationPage />);

    fireEvent.click(await screen.findByTestId('cancel-order-btn'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('confirm-order-status')).toHaveTextContent('Đã thanh toán');
  });

  it('đơn chưa thanh toán: nút chỉ ghi "Hủy đơn"', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({ items: [{ ...paidOrder, status: 'PENDING' }], total: 1 }),
    );
    render(<OrderConfirmationPage />);

    expect(await screen.findByTestId('cancel-order-btn')).toHaveTextContent(/^Hủy đơn$/);
  });

  it('quán đang pha chế, đã hoàn thành hoặc đã hủy: không có nút hủy', async () => {
    for (const status of ['PREPARING', 'READY', 'COMPLETED', 'CANCELLED']) {
      vi.restoreAllMocks();
      vi.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ items: [{ ...paidOrder, status }], total: 1 }));
      const { unmount } = render(<OrderConfirmationPage />);
      await screen.findByTestId('confirm-order-status');
      expect(screen.queryByTestId('cancel-order-btn')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('API từ chối (quán vừa bắt đầu pha): báo lỗi và cập nhật trạng thái mới', async () => {
    vi.spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ items: [paidOrder], total: 1 }))
      .mockResolvedValueOnce(
        jsonResponse(
          { statusCode: 409, error: 'Conflict', message: 'Invalid order state transition', code: 'INVALID_STATE_TRANSITION' },
          false,
          409,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ items: [{ ...paidOrder, status: 'PREPARING' }], total: 1 }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<OrderConfirmationPage />);

    fireEvent.click(await screen.findByTestId('cancel-order-btn'));

    expect(await screen.findByTestId('cancel-error')).toHaveTextContent('Không thể thực hiện thao tác');
    await waitFor(() => expect(screen.getByTestId('confirm-order-status')).toHaveTextContent('Đang pha chế'));
    expect(screen.queryByTestId('cancel-order-btn')).not.toBeInTheDocument();
  });

  it('đơn đã hủy trước đó có hoàn tiền: hiện dòng đã hoàn tiền', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        items: [
          {
            ...paidOrder,
            status: 'CANCELLED',
            refund: { method: 'CARD', amount: 70200, refundedAt: '2026-12-01T03:00:00.000Z' },
          },
        ],
        total: 1,
      }),
    );
    render(<OrderConfirmationPage />);

    expect(await screen.findByTestId('order-refund')).toHaveTextContent('Đã hoàn 70.200₫ về thẻ ngân hàng');
  });
});
