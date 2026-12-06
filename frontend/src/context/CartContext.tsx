'use client';

import { createContext, useState, useEffect, useContext, useRef, type ReactNode } from 'react';
import { useAuth } from './AuthContext';

export interface NegotiatedDeal {
  sessionId: string;
  skuCode: string;
  name: string;
  quantity: number;
  unitPrice: number;
  listPrice: number;
  imageUrl?: string | null;
}

export interface CartContextType {
  cart: Record<string, number>;
  deals: NegotiatedDeal[];
  saved: string[];
  addToCart: (skuCode: string, quantity?: number) => void;
  updateQuantity: (skuCode: string, delta: number) => void;
  removeFromCart: (skuCode: string) => void;
  addDeal: (deal: NegotiatedDeal) => void;
  removeDeal: (index: number) => void;
  toggleSave: (skuCode: string) => void;
  isSaved: (skuCode: string) => boolean;
  clearCart: () => void;
  cartCount: number;
  toastMessage: string | null;
  notify: (msg: string) => void;
}

const CartContext = createContext<CartContextType | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const activeUserKey = isAuthenticated && user?.id ? String(user.id) : 'guest';

  const [cart, setCart] = useState<Record<string, number>>({});
  const [deals, setDeals] = useState<NegotiatedDeal[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load user-scoped cart on mount and whenever auth user changes
  useEffect(() => {
    try {
      const cartKey = `handshake-cart-v1:${activeUserKey}`;
      const dealsKey = `handshake-deals-v1:${activeUserKey}`;

      const storedCartRaw = localStorage.getItem(cartKey);
      let nextCart: Record<string, number> = storedCartRaw ? JSON.parse(storedCartRaw) : {};

      // If user just signed in and had items in guest cart, merge them into user's cart
      if (activeUserKey !== 'guest') {
        const guestCartRaw = localStorage.getItem('handshake-cart-v1:guest');
        if (guestCartRaw) {
          const guestCart: Record<string, number> = JSON.parse(guestCartRaw);
          for (const [sku, qty] of Object.entries(guestCart)) {
            if (qty > 0) {
              nextCart = { ...nextCart, [sku]: (nextCart[sku] || 0) + qty };
            }
          }
          localStorage.removeItem('handshake-cart-v1:guest');
        }
      }

      const storedDealsRaw = localStorage.getItem(dealsKey);
      const nextDeals: NegotiatedDeal[] = storedDealsRaw ? JSON.parse(storedDealsRaw) : [];

      const storedSaved = localStorage.getItem('handshake-saved-v1');
      if (storedSaved) setSaved(JSON.parse(storedSaved));

      setCart(nextCart);
      setDeals(nextDeals);
    } catch {
      setCart({});
      setDeals([]);
    } finally {
      setLoadedKey(activeUserKey);
    }
  }, [activeUserKey]);

  // Persist cart only after the active user's storage key has been loaded
  useEffect(() => {
    if (loadedKey !== activeUserKey) return;
    try {
      localStorage.setItem(`handshake-cart-v1:${activeUserKey}`, JSON.stringify(cart));
      localStorage.setItem(`handshake-deals-v1:${activeUserKey}`, JSON.stringify(deals));
      localStorage.setItem('handshake-saved-v1', JSON.stringify(saved));
    } catch {}
  }, [cart, deals, saved, activeUserKey, loadedKey]);

  const notify = (msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  const addToCart = (skuCode: string, quantity = 1) => {
    setCart((prev) => ({
      ...prev,
      [skuCode]: (prev[skuCode] || 0) + quantity,
    }));
    notify('Added to cart');
  };

  const updateQuantity = (skuCode: string, delta: number) => {
    setCart((prev) => {
      const current = prev[skuCode] || 0;
      const next = current + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[skuCode];
        return copy;
      }
      return { ...prev, [skuCode]: next };
    });
  };

  const removeFromCart = (skuCode: string) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[skuCode];
      return copy;
    });
    notify('Removed from cart');
  };

  const addDeal = (deal: NegotiatedDeal) => {
    setDeals((prev) => [...prev, deal]);
    notify('Negotiated offer added to cart');
  };

  const removeDeal = (index: number) => {
    setDeals((prev) => prev.filter((_, i) => i !== index));
    notify('Offer removed from cart');
  };

  const toggleSave = (skuCode: string) => {
    setSaved((prev) => {
      const exists = prev.includes(skuCode);
      const next = exists ? prev.filter((code) => code !== skuCode) : [...prev, skuCode];
      notify(exists ? 'Removed from saved items' : 'Saved to your list');
      return next;
    });
  };

  const isSaved = (skuCode: string) => saved.includes(skuCode);

  const clearCart = () => {
    setCart({});
    setDeals([]);
    notify('Cart cleared');
  };

  const standardCount = Object.values(cart).reduce((sum, q) => sum + q, 0);
  const cartCount = standardCount;

  return (
    <CartContext.Provider
      value={{
        cart,
        deals,
        saved,
        addToCart,
        updateQuantity,
        removeFromCart,
        addDeal,
        removeDeal,
        toggleSave,
        isSaved,
        clearCart,
        cartCount,
        toastMessage,
        notify,
      }}
    >
      {children}
      {toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}
    </CartContext.Provider>
  );
}

export function useOptionalCart() {
  return useContext(CartContext);
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
