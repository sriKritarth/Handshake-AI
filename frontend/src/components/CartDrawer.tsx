'use client';

import React, { useMemo, useState } from 'react';
import styles from './CartDrawer.module.css';
import { useCart } from '../context/CartContext';
import { useCatalog } from '../hooks/useCatalog';
import { useAuth } from '../context/AuthContext';
import { checkoutCart } from '../api/cart';
import { formatPrice } from '../api/client';
import { getOptimizedImageUrl, handleImageError } from '../utils/images';
import { Spinner } from './Spinner';

export interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
}

export function CartDrawer({ isOpen, onClose, onOpenAuth }: CartDrawerProps) {
  const { cart, updateQuantity, removeFromCart, clearCart, notify } = useCart();
  const { data: catalog = [] } = useCatalog();
  const { isAuthenticated } = useAuth();

  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cartItems = useMemo(() => {
    const skuMap = new Map(catalog.map((sku) => [sku.sku_code, sku]));
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([skuCode, quantity]) => {
        const product = skuMap.get(skuCode);
        const unitPrice = product?.base_price ?? 0;
        return {
          skuCode,
          quantity,
          name: product?.name || 'Wholesale Item',
          unitPrice,
          lineTotal: unitPrice * quantity,
          imageUrl: getOptimizedImageUrl(
            product?.secure_url || product?.Image_url || product?.image_url,
            240,
            product?.name || skuCode
          ),
        };
      });
  }, [cart, catalog]);

  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.lineTotal, 0),
    [cartItems]
  );

  if (!isOpen) return null;

  const handleCheckout = async () => {
    if (!cartItems.length || isCheckingOut) return;

    if (!isAuthenticated) {
      onClose();
      onOpenAuth();
      notify('Please sign in to proceed to checkout.');
      return;
    }

    setIsCheckingOut(true);
    setErrorMsg(null);

    try {
      const payload = cartItems.map((item) => ({
        sku_code: item.skuCode,
        quantity: item.quantity,
      }));
      const res = await checkoutCart(payload);

      if (!res.success || !res.payment_url) {
        setErrorMsg(res.message || 'Unable to complete cart checkout right now.');
        return;
      }

      clearCart();
      notify('Redirecting to payment...');
      window.location.href = res.payment_url;
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reach checkout right now. Please try again.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose} role="dialog" aria-modal="true" aria-label="Shopping cart">
      <div className={styles.drawer} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>Your Cart</h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close cart drawer"
          >
            ✕
          </button>
        </div>

        <div className={styles.content}>
          {errorMsg && <div className={styles.errorBox}>{errorMsg}</div>}

          {cartItems.length === 0 ? (
            <div className={styles.emptyState}>
              <p>Your cart is empty. Add items from the catalog to buy at list price.</p>
              <button type="button" className={styles.browseBtn} onClick={onClose}>
                Browse Products
              </button>
            </div>
          ) : (
            cartItems.map((item) => (
              <div key={item.skuCode} className={styles.itemCard}>
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className={styles.itemImg}
                  onError={(e) => handleImageError(e, item.name)}
                />

                <div className={styles.itemInfo}>
                  <div className={styles.itemName}>{item.name}</div>
                  <div className={styles.itemPrice}>{formatPrice(item.unitPrice)} each</div>

                  <div className={styles.itemControls}>
                    <div className={styles.qtyBox}>
                      <button
                        type="button"
                        className={styles.qtyBtn}
                        onClick={() => updateQuantity(item.skuCode, -1)}
                        aria-label={`Decrease quantity of ${item.name}`}
                      >
                        -
                      </button>
                      <span className={styles.qtyVal}>{item.quantity}</span>
                      <button
                        type="button"
                        className={styles.qtyBtn}
                        onClick={() => updateQuantity(item.skuCode, 1)}
                        aria-label={`Increase quantity of ${item.name}`}
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      className={styles.removeBtn}
                      onClick={() => removeFromCart(item.skuCode)}
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className={styles.lineTotal}>{formatPrice(item.lineTotal)}</div>
              </div>
            ))
          )}
        </div>

        {cartItems.length > 0 && (
          <div className={styles.footer}>
            <div className={styles.summaryRow}>
              <span>Subtotal</span>
              <span className={styles.totalValue}>{formatPrice(subtotal)}</span>
            </div>
            <button
              type="button"
              className={styles.checkoutBtn}
              onClick={handleCheckout}
              disabled={isCheckingOut}
            >
              {isCheckingOut ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <Spinner size="sm" />
                  <span>Connecting to Razorpay...</span>
                </span>
              ) : (
                'Proceed to Checkout ↗'
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
