'use client';

import React, { useState, useEffect, useRef, type FormEvent } from 'react';
import styles from './NegotiationDialog.module.css';
import { useNegotiationSession } from '../hooks/useNegotiationSession';
import { formatPrice } from '../api/client';
import type { CatalogSku } from '../api/schemas';
import { useAuth } from '../context/AuthContext';
import { Spinner } from './Spinner';

export interface NegotiationDialogProps {
  isOpen: boolean;
  sessionId: string | null;
  product: CatalogSku | null;
  initialQuantity?: number;
  onClose: () => void;
  onOpenAuth?: () => void;
  onProceedToCheckout?: () => void;
}

export function NegotiationDialog({
  isOpen,
  sessionId,
  product,
  initialQuantity = 1,
  onClose,
  onOpenAuth,
  onProceedToCheckout,
}: NegotiationDialogProps) {
  const { isAuthenticated } = useAuth();
  const [offerPrice, setOfferPrice] = useState<string>('');
  const [buyerMessage, setBuyerMessage] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(initialQuantity);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [a2aNotice, setA2aNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'accept' | 'decline' | null>(null);
  const [bridgeUrl, setBridgeUrl] = useState<string | null>(null);
  const [bridgeSecondsLeft, setBridgeSecondsLeft] = useState<number>(8);
  const enableA2aV2 = process.env.NEXT_PUBLIC_ENABLE_A2A === 'true';

  const {
    session,
    transcript,
    currentQuote,
    isBusy,
    isLiveConnected,
    errorText,
    status,
    checkoutUrl,
    hydrate,
    submitOffer,
    acceptDeal,
    declineOffer,
    suggestBestPrice,
    autoNegotiate,
    closeStream,
    setErrorText,
  } = useNegotiationSession();

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Hydrate session or reset form on open
  useEffect(() => {
    if (isOpen && sessionId) {
      setBridgeUrl(null);
      setPendingAction(null);
      hydrate(sessionId);
    } else {
      setBridgeUrl(null);
      setPendingAction(null);
      closeStream();
    }
  }, [isOpen, sessionId, hydrate, closeStream]);

  // Smooth 8-second Confirmation Bridge countdown after deal is accepted
  useEffect(() => {
    if (!bridgeUrl) return;
    setBridgeSecondsLeft(8);

    const interval = setInterval(() => {
      setBridgeSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    const timer = setTimeout(() => {
      window.location.href = bridgeUrl;
    }, 8000);

    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [bridgeUrl]);

  // Set initial suggested offer price once when dialog opens or product changes
  useEffect(() => {
    if (isOpen && product?.base_price) {
      const suggestedStart = Math.round(product.base_price * 0.9);
      setOfferPrice(String(suggestedStart));
      setBuyerMessage('');
    }
  }, [isOpen, product?.sku_code]);

  // Sync initial quantity
  useEffect(() => {
    if (initialQuantity > 0) {
      setQuantity(initialQuantity);
    }
  }, [initialQuantity]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [transcript]);

  // Handle ESC key press
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !product) return null;

  const isTerminal = ['AGREED', 'REJECTED', 'EXPIRED', 'PAID'].includes(status);
  const isAgreed = status === 'AGREED' || currentQuote?.accepted === true;

  const handlePropose = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy || isTerminal) return;

    if (!isAuthenticated) {
      if (onOpenAuth) onOpenAuth();
      return;
    }

    const priceNum = Number(offerPrice);
    if (isNaN(priceNum) || priceNum <= 0) {
      setErrorText('Please enter a valid price greater than ₹0.');
      return;
    }

    await submitOffer(priceNum, quantity, buyerMessage.trim());
    setBuyerMessage('');
  };

  const handleAccept = async () => {
    if (!product || isBusy) return;
    if (isAgreed && checkoutUrl) {
      setBridgeUrl(checkoutUrl);
      return;
    }
    setPendingAction('accept');
    try {
      const nextUrl = await acceptDeal(product);
      if (nextUrl) {
        setBridgeUrl(nextUrl);
      } else if (onProceedToCheckout) {
        onClose();
        onProceedToCheckout();
      }
    } finally {
      setPendingAction(null);
    }
  };

  const handleDecline = async () => {
    if (isBusy) return;
    setPendingAction('decline');
    try {
      await declineOffer();
    } finally {
      setPendingAction(null);
    }
  };

  const handleSuggest = async () => {
    if (!enableA2aV2) {
      setA2aNotice('Suggest Best Price is coming soon in v2.');
      return;
    }
    const target = offerPrice ? Number(offerPrice) : undefined;
    await suggestBestPrice(target);
  };

  const handleAutoRun = async () => {
    if (!enableA2aV2) {
      setA2aNotice('Auto-Negotiate is coming soon in v2.');
      return;
    }
    const target = offerPrice ? Number(offerPrice) : undefined;
    await autoNegotiate(target);
  };

  const listUnitPrice = product.base_price || 0;
  const currentUnitPrice = currentQuote?.unitPrice || listUnitPrice;
  const quoteQty = currentQuote?.quantity || quantity;
  const savingsPerUnit = Math.max(0, listUnitPrice - currentUnitPrice);
  const savingsPercent =
    listUnitPrice > 0 && savingsPerUnit > 0
      ? Math.round((savingsPerUnit / listUnitPrice) * 100)
      : 0;

  return (
    <div
      className={`${styles.overlay} ${isExpanded ? styles.overlayExpanded : ''}`}
      onClick={isExpanded ? onClose : undefined}
      role="dialog"
      aria-modal={isExpanded}
      aria-labelledby="negotiation-title"
    >
      <div
        className={`${styles.modal} ${isExpanded ? styles.modalExpanded : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.productSummary}>
            <div className={styles.headerTopRow}>
              <span className={styles.badge}>Price Offer</span>
              <span className={styles.liveIndicator}>
                <span
                  className={`${styles.liveDot} ${
                    !isLiveConnected ? styles.liveDotOffline : ''
                  }`}
                />
                {isLiveConnected ? 'Connected' : 'Standby'}
              </span>
            </div>
            <h2 id="negotiation-title" className={styles.productName}>
              {product.name}
            </h2>
            <div className={styles.pricingMeta}>
              List Price: {formatPrice(product.base_price)}
            </div>
          </div>

          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-label={isExpanded ? 'Dock chat to bottom right' : 'Expand chat window'}
              title={isExpanded ? 'Minimize chat' : 'Expand chat'}
            >
              {isExpanded ? (
                <svg viewBox="0 0 24 24" fill="none">
                  <polyline points="4 14 10 14 10 20" />
                  <polyline points="20 10 14 10 14 4" />
                  <line x1="14" y1="10" x2="21" y2="3" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none">
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label="Close negotiation dialog"
              title="Close chat"
            >
              <svg viewBox="0 0 24 24">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Body / Chat */}
        <div className={styles.body}>
          <div className={styles.chatTranscript} role="log" aria-live="polite">
            {transcript.map((msg) => {
              const isBuyer = msg.sender === 'BUYER';
              const isSeller = msg.sender === 'SELLER';
              const isAssistant = msg.sender === 'ASSISTANT';
              const isSystem = msg.sender === 'SYSTEM';

              return (
                <div
                  key={msg.id}
                  className={`${styles.messageRow} ${
                    isBuyer
                      ? styles.rowBuyer
                      : isSeller
                      ? styles.rowSeller
                      : isAssistant
                      ? styles.rowAssistant
                      : styles.rowSystem
                  }`}
                >
                  {!isSystem && (
                    <span className={styles.messageSender}>
                      {isBuyer ? 'You' : isAssistant ? 'Pricing Assistant' : 'Wholesale Supplier'}
                    </span>
                  )}
                  <div
                    className={`${styles.bubble} ${
                      isBuyer
                        ? styles.bubbleBuyer
                        : isSeller
                        ? styles.bubbleSeller
                        : isAssistant
                        ? styles.bubbleAssistant
                        : styles.bubbleSystem
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className={styles.messageTime}>{msg.timestamp}</span>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Error Banner */}
          {errorText && (
            <div className={styles.errorBanner} role="alert">
              {errorText}
            </div>
          )}

          {/* Current Best Quote Floating Card */}
          {currentQuote && (
            <div className={styles.quoteCard}>
              <div className={styles.quoteInfo}>
                <span className={styles.quoteLabel}>
                  {isAgreed ? 'Agreed Deal Price' : 'Current Active Offer'}
                </span>
                <span className={styles.quotePrice}>
                  {formatPrice(currentUnitPrice)}
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 400 }}>
                    {' '}
                    / unit ({quoteQty} units · {formatPrice(currentUnitPrice * quoteQty)})
                  </span>
                </span>
                {savingsPercent > 0 && (
                  <span className={styles.quoteSavings}>
                    Save {savingsPercent}% off standard wholesale rate
                  </span>
                )}
              </div>

              <div className={styles.quoteActions}>
                {!isTerminal && (
                  <button
                    type="button"
                    className={styles.declineBtn}
                    onClick={handleDecline}
                    disabled={isBusy}
                  >
                    {pendingAction === 'decline' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Spinner size="sm" />
                        <span>Ending...</span>
                      </span>
                    ) : (
                      'Decline & Walk Away'
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.acceptDealBtn}
                  onClick={handleAccept}
                  disabled={isBusy}
                >
                  {pendingAction === 'accept' ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Spinner size="sm" />
                      <span>Confirming deal...</span>
                    </span>
                  ) : isAgreed ? (
                    'Pay Now ↗'
                  ) : (
                    'Accept Deal ↗'
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className={styles.footer}>
          {!isTerminal ? (
            <>
              {/* Quick AI & volume helpers */}
              <div className={styles.quickActions}>
                <button
                  type="button"
                  className={`${styles.actionPill} ${!enableA2aV2 ? styles.actionPillLocked : ''}`}
                  onClick={handleSuggest}
                  disabled={enableA2aV2 ? isBusy : false}
                  aria-disabled={!enableA2aV2}
                  title={enableA2aV2 ? 'Evaluation from shopping assistant' : 'Coming soon in v2'}
                >
                  <span>{enableA2aV2 ? '⚡' : '🔒'} Suggest Best Price</span>
                  {!enableA2aV2 && <span className={styles.v2Tag}>v2</span>}
                </button>
                <button
                  type="button"
                  className={`${styles.actionPill} ${!enableA2aV2 ? styles.actionPillLocked : ''}`}
                  onClick={handleAutoRun}
                  disabled={enableA2aV2 ? isBusy : false}
                  aria-disabled={!enableA2aV2}
                  title={enableA2aV2 ? 'Multi-round autonomous bargaining' : 'Coming soon in v2'}
                >
                  <span>{enableA2aV2 ? '⚡' : '🔒'} Auto-Negotiate</span>
                  {!enableA2aV2 && <span className={styles.v2Tag}>v2</span>}
                </button>
              </div>

              {a2aNotice && (
                <div className={styles.a2aNotice} role="status">
                  {a2aNotice}
                </div>
              )}

              {/* Offer Form */}
              <form className={styles.inputForm} onSubmit={handlePropose}>
                <input
                  type="text"
                  maxLength={250}
                  className={styles.messageInput}
                  placeholder="Add a note for the supplier (optional)..."
                  value={buyerMessage}
                  onChange={(e) => setBuyerMessage(e.target.value)}
                  disabled={isBusy}
                />

                <div className={styles.inputRow}>
                  <div className={styles.qtyAdjuster}>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={isBusy || quantity <= 1}
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span className={styles.qtyDisplay}>{quantity}</span>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => setQuantity((q) => Math.min(100, q + 1))}
                      disabled={isBusy || quantity >= 100}
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>

                  <div className={styles.inputGroup}>
                    <span className={styles.currencyPrefix}>₹</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      className={styles.offerInput}
                      placeholder="Enter offer price per unit"
                      value={offerPrice}
                      onChange={(e) => setOfferPrice(e.target.value.replace(/[^0-9]/g, ''))}
                      disabled={isBusy}
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    className={styles.submitOfferBtn}
                    disabled={isBusy || !offerPrice}
                  >
                    {isBusy ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                        <Spinner size="sm" />
                        <span>Submitting...</span>
                      </span>
                    ) : (
                      'Propose Price'
                    )}
                  </button>
                </div>
              </form>
            </>
          ) : bridgeUrl ? (
            <div className={styles.bridgeCard} role="status" aria-live="polite">
              <div className={styles.bridgeHeader}>
                <span className={styles.bridgeCheck}>✓</span>
                <div>
                  <div className={styles.bridgeTitle}>
                    Deal Confirmed at {formatPrice(currentUnitPrice)}/unit
                  </div>
                  <div className={styles.bridgeSubtitle}>
                    <span>
                      Redirecting to secure Razorpay checkout in {bridgeSecondsLeft}s...
                    </span>
                  </div>
                </div>
              </div>
              <div className={styles.bridgeActions}>
                <button
                  type="button"
                  className={styles.bridgePayBtn}
                  onClick={() => {
                    window.location.href = bridgeUrl;
                  }}
                >
                  Continue to Razorpay ↗
                </button>
                <button
                  type="button"
                  className={styles.bridgeLaterBtn}
                  onClick={() => setBridgeUrl(null)}
                >
                  Pay Later
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.concludedNotice}>
              {status === 'AGREED'
                ? 'Deal confirmed! Click Pay Now above to complete payment, or pay anytime from My Offers.'
                : status === 'REJECTED'
                  ? 'Offer declined. You can start a fresh offer on any product anytime.'
                  : 'This negotiation has concluded. You can start a fresh offer anytime.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
