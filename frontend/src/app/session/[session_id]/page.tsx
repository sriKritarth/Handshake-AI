'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { hydrateSessionDetails, type SessionDetail } from '../../../api/negotiation';
import { formatPrice } from '../../../api/client';
import { Spinner } from '../../../components/Spinner';

export default function SessionOrderStatusPage() {
  const params = useParams<{ session_id: string }>();
  const searchParams = useSearchParams();
  const sessionId = params?.session_id || '';
  const isPaidRedirect = Boolean(searchParams.get('paid'));

  const [order, setOrder] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setLoading(false);
      return;
    }

    let active = true;
    hydrateSessionDetails(sessionId)
      .then((data) => {
        if (active) setOrder(data);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'Unable to load order details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sessionId]);

  const unitPrice = order?.final_agreed_price ?? order?.latest_seller_price ?? order?.base_price ?? 0;
  const qty = order?.quantity || 1;
  const totalAmount = unitPrice * qty;
  const statusUpper = String(order?.status || (isPaidRedirect ? 'PAID' : 'IN_PROGRESS')).toUpperCase();
  const isOrderPlaced = statusUpper === 'PAID' || isPaidRedirect;

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: '#f7f7f2',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          background: '#ffffff',
          border: '1px solid #e5e7eb',
          borderRadius: '14px',
          padding: '28px',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.06)',
        }}
      >
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', padding: '16px 0' }}>
            <Spinner size="md" />
            <p style={{ textAlign: 'center', color: '#6b7280', fontSize: '0.95rem' }}>
              Loading order details...
            </p>
          </div>
        ) : error && !isPaidRedirect ? (
          <div style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '8px', color: '#111827' }}>
              Order Details Unavailable
            </h1>
            <p style={{ color: '#6b7280', fontSize: '0.9rem', marginBottom: '20px' }}>{error}</p>
            <Link
              href="/"
              style={{
                display: 'inline-block',
                padding: '10px 20px',
                background: '#111827',
                color: '#ffffff',
                borderRadius: '8px',
                textDecoration: 'none',
                fontWeight: 600,
                fontSize: '0.9rem',
              }}
            >
              Back to Catalog
            </Link>
          </div>
        ) : (
          <>
            <div style={{ textAlign: 'center', marginBottom: '22px' }}>
              <div
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '50%',
                  background: isOrderPlaced ? '#dcfce7' : '#fef3c7',
                  color: isOrderPlaced ? '#166534' : '#92400e',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.5rem',
                  fontWeight: 700,
                  marginBottom: '12px',
                }}
              >
                {isOrderPlaced ? '✓' : '•'}
              </div>
              <h1 style={{ fontSize: '1.35rem', fontWeight: 700, color: '#111827', marginBottom: '4px' }}>
                {isOrderPlaced ? 'Order Placed' : 'Order Summary'}
              </h1>
              <p style={{ color: '#6b7280', fontSize: '0.88rem' }}>
                {isOrderPlaced
                  ? 'Your wholesale payment has been confirmed.'
                  : 'Review your current negotiation status below.'}
              </p>
            </div>

            <div
              style={{
                background: '#f9fafb',
                border: '1px solid #e5e7eb',
                borderRadius: '10px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '0.88rem',
                marginBottom: '22px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#6b7280' }}>Product</span>
                <strong style={{ color: '#111827', textAlign: 'right' }}>
                  {order?.product_name || 'Wholesale Order'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#6b7280' }}>Quantity</span>
                <span style={{ color: '#111827' }}>{qty} unit{qty === 1 ? '' : 's'}</span>
              </div>
              {unitPrice > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                    <span style={{ color: '#6b7280' }}>Agreed Unit Price</span>
                    <span style={{ color: '#111827' }}>{formatPrice(unitPrice)}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '12px',
                      paddingTop: '8px',
                      borderTop: '1px solid #e5e7eb',
                      fontWeight: 700,
                      fontSize: '0.95rem',
                    }}
                  >
                    <span style={{ color: '#111827' }}>Total Amount</span>
                    <span style={{ color: '#15803d' }}>{formatPrice(totalAmount)}</span>
                  </div>
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#6b7280' }}>Status</span>
                <strong style={{ color: isOrderPlaced ? '#166534' : '#111827' }}>{statusUpper}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#6b7280' }}>Order Date</span>
                <span style={{ color: '#111827' }}>{new Date().toLocaleDateString('en-IN')}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <Link
                href="/"
                style={{
                  flex: 1,
                  textAlign: 'center',
                  padding: '11px 16px',
                  background: '#111827',
                  color: '#ffffff',
                  borderRadius: '8px',
                  textDecoration: 'none',
                  fontWeight: 600,
                  fontSize: '0.9rem',
                }}
              >
                Back to Catalog
              </Link>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
