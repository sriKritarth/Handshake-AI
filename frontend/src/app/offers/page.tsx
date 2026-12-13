'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from './offers.module.css';
import { Header } from '../../components/Header';
import { Footer } from '../../components/Footer';
import { CartDrawer } from '../../components/CartDrawer';
import { AuthModal, type AuthMode } from '../../components/AuthModal';
import { NegotiationDialog } from '../../components/NegotiationDialog';
import { Spinner } from '../../components/Spinner';
import { fetchBuyerNegotiationHistory, type SessionSummary } from '../../api/negotiation';
import { formatPrice } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import type { CatalogSku } from '../../api/schemas';

const VALID_STATUSES = ['ALL', 'IN_PROGRESS', 'AGREED', 'PAID'] as const;
type OfferTabStatus = (typeof VALID_STATUSES)[number];

const TAB_LABELS: Record<OfferTabStatus, string> = {
  ALL: 'Recent Offers',
  IN_PROGRESS: 'Active',
  AGREED: 'Agreed',
  PAID: 'Paid',
};

function getPageLimitForStatus(status: OfferTabStatus): number {
  return status === 'AGREED' ? 20 : 5;
}

function OffersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const rawStatus = (searchParams.get('status') || 'ALL').toUpperCase();
  const activeStatus: OfferTabStatus = VALID_STATUSES.includes(rawStatus as OfferTabStatus)
    ? (rawStatus as OfferTabStatus)
    : 'ALL';

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [redirectingSessionId, setRedirectingSessionId] = useState<string | null>(null);

  // Shared drawers & modals
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode>('login');

  // Resume negotiation dialog
  const [negotiationDialogOpen, setNegotiationDialogOpen] = useState(false);
  const [negotiationSessionId, setNegotiationSessionId] = useState<string | null>(null);
  const [negotiationProduct, setNegotiationProduct] = useState<CatalogSku | null>(null);

  const loadOffers = useCallback(
    async (targetPage: number, targetStatus: OfferTabStatus) => {
      if (!isAuthenticated) return;
      setIsLoading(true);
      setErrorMsg(null);

      try {
        const limit = getPageLimitForStatus(targetStatus);
        const res = await fetchBuyerNegotiationHistory(targetPage, targetStatus, limit);
        setSessions(res.sessions);
        setTotalPages(Math.max(1, res.totalPages));
        setHasMore(res.hasMore);
        setPage(res.page);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unable to load your offers right now.');
      } finally {
        setIsLoading(false);
      }
    },
    [isAuthenticated]
  );

  useEffect(() => {
    if (isAuthenticated) {
      setPage(1);
      loadOffers(1, activeStatus);
    }
  }, [isAuthenticated, activeStatus, loadOffers]);

  const handleTabChange = (nextStatus: OfferTabStatus) => {
    router.replace(`/offers?status=${nextStatus}`);
  };

  const handleResumeSession = (item: SessionSummary) => {
    setNegotiationSessionId(item.session_id);
    setNegotiationProduct({
      sku_code: item.sku_code,
      name: item.product_name,
      base_price: item.base_price,
      description: '',
      inventory_count: 50,
      is_active: true,
      category: 'Wholesale',
    } as CatalogSku);
    setNegotiationDialogOpen(true);
  };

  return (
    <div className={styles.pageShell}>
      <Header
        onOpenCart={() => setCartDrawerOpen(true)}
        onOpenAuth={() => {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }}
        onOpenSignup={() => {
          setAuthModalMode('signup');
          setAuthModalOpen(true);
        }}
      />

      <main id="main-content" className={styles.main}>
        <div className="wrap">
          <div className={styles.topBar}>
            <div>
              <Link href="/#collection" className={styles.breadcrumb}>
                ← Back to Catalog
              </Link>
              <h1 className={styles.title}>My Offers</h1>
              <p className={styles.subtitle}>
                Track your wholesale negotiations, complete pending payments, and review placed orders.
              </p>
            </div>
          </div>

          <div className={styles.tabs} role="tablist" aria-label="Filter offers by status">
            {VALID_STATUSES.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeStatus === tab}
                className={`${styles.tab} ${activeStatus === tab ? styles.tabActive : ''}`}
                onClick={() => handleTabChange(tab)}
              >
                {TAB_LABELS[tab]}
              </button>
            ))}
          </div>

          {!authLoading && !isAuthenticated ? (
            <div className={styles.stateBox}>
              <p>Please sign in to view your wholesale offers and orders.</p>
              <button
                type="button"
                className={styles.primaryLink}
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
              >
                Sign in
              </button>
            </div>
          ) : (
            <>
              {errorMsg && <div className={styles.errorBox}>{errorMsg}</div>}

              {isLoading ? (
                <div className={styles.list} aria-label="Loading offers">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className={styles.skeletonCard} aria-hidden="true">
                      <div className={styles.skeletonCol}>
                        <div className={styles.skeletonBar} style={{ width: '48%', height: '18px' }} />
                        <div className={styles.skeletonBar} style={{ width: '32%' }} />
                      </div>
                      <div className={styles.skeletonBar} style={{ width: '110px', height: '34px' }} />
                    </div>
                  ))}
                </div>
              ) : sessions.length === 0 ? (
                <div className={styles.stateBox}>
                  <p>
                    {activeStatus === 'IN_PROGRESS'
                      ? 'You have no active negotiations right now.'
                      : activeStatus === 'AGREED'
                      ? 'No agreed deals awaiting payment.'
                      : activeStatus === 'PAID'
                      ? 'No paid orders yet.'
                      : 'You have not made any offers yet.'}
                  </p>
                  <Link href="/#collection" className={styles.primaryLink}>
                    Browse Wholesale Catalog
                  </Link>
                </div>
              ) : (
                <div className={styles.list}>
                  {sessions.map((item) => {
                    const statusUpper = item.status.toUpperCase();
                    const paymentStatusUpper = (item.payment_status || '').toUpperCase();
                    const isPaid = statusUpper === 'PAID' || paymentStatusUpper === 'PAID';
                    const isUnpaidAgreed = statusUpper === 'AGREED' && !isPaid;

                    const badgeClass = isPaid
                      ? styles.statusPaid
                      : statusUpper === 'AGREED'
                      ? styles.statusAgreed
                      : statusUpper === 'IN_PROGRESS'
                      ? styles.statusInProgress
                      : styles.statusClosed;

                    const displayPrice = item.agreed_price ?? item.latest_counter ?? item.base_price;

                    return (
                      <article key={item.session_id} className={styles.card}>
                        <div className={styles.cardLeft}>
                          <div className={styles.cardHeader}>
                            <h2 className={styles.productName}>{item.product_name}</h2>
                            <span className={`${styles.statusBadge} ${badgeClass}`}>
                              {statusUpper === 'IN_PROGRESS'
                                ? 'Negotiating'
                                : isPaid
                                ? 'Order Placed'
                                : statusUpper}
                            </span>
                          </div>
                          <div className={styles.metaRow}>
                            {item.quantity} unit{item.quantity === 1 ? '' : 's'} · Started {item.created_date}
                          </div>
                        </div>

                        <div className={styles.cardRight}>
                          <div className={styles.priceBox}>
                            <span className={styles.priceLabel}>
                              {item.agreed_price ? 'Agreed Price' : 'Current Offer'}
                            </span>
                            <span className={styles.priceValue}>{formatPrice(displayPrice)}</span>
                          </div>

                          {isUnpaidAgreed && item.checkout_url ? (
                            <button
                              type="button"
                              className={styles.payNowBtn}
                              disabled={redirectingSessionId === item.session_id}
                              onClick={() => {
                                setRedirectingSessionId(item.session_id);
                                window.location.href = item.checkout_url!;
                              }}
                            >
                              {redirectingSessionId === item.session_id ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                  <Spinner size="sm" />
                                  <span>Connecting to Razorpay...</span>
                                </span>
                              ) : (
                                'Pay Now ↗'
                              )}
                            </button>
                          ) : statusUpper === 'IN_PROGRESS' ? (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              onClick={() => handleResumeSession(item)}
                            >
                              Continue Bargaining ↗
                            </button>
                          ) : (
                            <Link href={`/session/${item.session_id}`} className={styles.actionBtn}>
                              View Order ↗
                            </Link>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {(page > 1 || hasMore) && (
                <div className={styles.paginationBar}>
                  <button
                    type="button"
                    className={styles.pageBtn}
                    onClick={() => loadOffers(page - 1, activeStatus)}
                    disabled={isLoading || page <= 1}
                  >
                    ← Prev
                  </button>
                  <span className={styles.pageInfo}>
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className={styles.pageBtn}
                    onClick={() => loadOffers(page + 1, activeStatus)}
                    disabled={isLoading || !hasMore}
                  >
                    Next →
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <Footer />

      <NegotiationDialog
        isOpen={negotiationDialogOpen}
        sessionId={negotiationSessionId}
        product={negotiationProduct}
        onClose={() => {
          setNegotiationDialogOpen(false);
          setNegotiationSessionId(null);
          loadOffers(page, activeStatus);
        }}
        onOpenAuth={() => {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }}
      />

      <CartDrawer
        isOpen={cartDrawerOpen}
        onClose={() => setCartDrawerOpen(false)}
        onOpenAuth={() => {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default function OffersPage() {
  return (
    <Suspense fallback={null}>
      <OffersContent />
    </Suspense>
  );
}
