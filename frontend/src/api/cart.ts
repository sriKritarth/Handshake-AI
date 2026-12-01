import { apiClient } from './client';

export interface CartCheckoutItem {
  sku_code: string;
  quantity: number;
}

export interface CartCheckoutResponse {
  success: boolean;
  stock_available?: boolean;
  session_id?: string;
  payment_url?: string;
  amount?: number;
  message?: string;
}

export async function checkoutCart(items: CartCheckoutItem[]): Promise<CartCheckoutResponse> {
  if (!items.length) {
    throw new Error('Your cart is empty.');
  }

  return apiClient.post<CartCheckoutResponse>('/checkout/cart', { items });
}
