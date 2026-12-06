'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import styles from './Header.module.css';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { Spinner } from './Spinner';

export interface HeaderProps {
  onOpenCart?: () => void;
  onOpenAuth: () => void;
  onOpenSignup?: () => void;
  onSearchFocus?: () => void;
}

export function Header({
  onOpenCart,
  onOpenAuth,
  onOpenSignup,
  onSearchFocus,
}: HeaderProps) {
  const { user, isAuthenticated, logout } = useAuth();
  const { cartCount, notify } = useCart();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <>
      <div className="utility">Curated wholesale goods · Direct supplier pricing</div>
      <div className={styles.stickyBar}>
        <div className="wrap">
          <header className={styles.header}>
            <Link href="/" className={styles.brand} aria-label="Handshake AI home">
              <span className={styles.mark} aria-hidden="true">
                h
              </span>
              handshake<small>AI</small>
            </Link>

            <nav className={styles.nav} aria-label="Main navigation">
              <Link href="/#collection">Products</Link>
              <Link href="/#about">About</Link>
              <a
                href="https://kritarthdev.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Contact me
              </a>
            </nav>

            <div className={styles.tools}>
              {onSearchFocus && (
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={onSearchFocus}
                  aria-label="Search products"
                  title="Search products"
                >
                  <svg viewBox="0 0 24 24">
                    <circle cx="10.5" cy="10.5" r="6.5" />
                    <path d="m16 16 5 5" />
                  </svg>
                </button>
              )}

              {!isAuthenticated && (
                <div className={styles.authGroup}>
                  <button type="button" className={styles.authBtn} onClick={onOpenAuth}>
                    Sign in
                  </button>
                  <button
                    type="button"
                    className={styles.signupBtn}
                    onClick={onOpenSignup || onOpenAuth}
                  >
                    Create account
                  </button>
                </div>
              )}

              <div className={styles.menuWrap} ref={menuRef}>
                <button
                  type="button"
                  className={styles.menuBtn}
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="Toggle account and navigation menu"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                >
                  {isAuthenticated && cartCount > 0 && !menuOpen && (
                    <span className={styles.menuCartDot} aria-hidden="true">
                      {cartCount}
                    </span>
                  )}
                  {menuOpen ? (
                    <svg viewBox="0 0 24 24">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24">
                      <line x1="4" y1="7" x2="20" y2="7" />
                      <line x1="4" y1="12" x2="20" y2="12" />
                      <line x1="4" y1="17" x2="20" y2="17" />
                    </svg>
                  )}
                </button>

                {menuOpen && (
                  <div className={styles.menuDropdown} role="menu">
                    {isAuthenticated && user ? (
                      <div className={styles.menuProfile}>
                        <div className={styles.menuUserInfo}>
                          <span className={styles.menuUserName}>Hi, {user.first_name}</span>
                          <span className={styles.roleTag}>
                            {user.role === 'buyer' ? 'Buyer' : user.role === 'merchant' ? 'Supplier' : 'Admin'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={styles.signOutBtn}
                          disabled={isLoggingOut}
                          onClick={async () => {
                            if (isLoggingOut) return;
                            setIsLoggingOut(true);
                            try {
                              await logout();
                              setMenuOpen(false);
                              notify('Signed out.');
                            } finally {
                              setIsLoggingOut(false);
                            }
                          }}
                        >
                          {isLoggingOut ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <Spinner size="sm" />
                              <span>Signing out...</span>
                            </span>
                          ) : (
                            'Sign out'
                          )}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={styles.authBtn}
                        style={{ width: '100%', marginBottom: '4px' }}
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenAuth();
                        }}
                      >
                        Sign in / Create account
                      </button>
                    )}

                    {onOpenCart && (
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.menuItem}
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenCart();
                        }}
                      >
                        <span>My Cart</span>
                        <span className={styles.menuCount}>{cartCount}</span>
                      </button>
                    )}

                    {isAuthenticated && (
                      <>
                        <div className={styles.menuDivider} />
                        <div className={styles.menuSectionTitle}>My Offers</div>
                        <Link
                          href="/offers?status=ALL"
                          className={styles.menuSubItem}
                          onClick={() => setMenuOpen(false)}
                        >
                          <span>Recent Offers</span>
                          <span>→</span>
                        </Link>
                        <Link
                          href="/offers?status=IN_PROGRESS"
                          className={styles.menuSubItem}
                          onClick={() => setMenuOpen(false)}
                        >
                          <span>Active</span>
                          <span>→</span>
                        </Link>
                        <Link
                          href="/offers?status=AGREED"
                          className={styles.menuSubItem}
                          onClick={() => setMenuOpen(false)}
                        >
                          <span>Agreed</span>
                          <span>→</span>
                        </Link>
                        <Link
                          href="/offers?status=PAID"
                          className={styles.menuSubItem}
                          onClick={() => setMenuOpen(false)}
                        >
                          <span>Paid</span>
                          <span>→</span>
                        </Link>
                      </>
                    )}

                    <div className={styles.mobileNavSection}>
                      <div className={styles.menuDivider} />
                      <Link
                        href="/#collection"
                        className={styles.menuItem}
                        onClick={() => setMenuOpen(false)}
                      >
                        Products
                      </Link>
                      <Link
                        href="/#about"
                        className={styles.menuItem}
                        onClick={() => setMenuOpen(false)}
                      >
                        About
                      </Link>
                      <a
                        href="https://kritarthdev.vercel.app/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.menuItem}
                        onClick={() => setMenuOpen(false)}
                      >
                        Contact me
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>
        </div>
      </div>
    </>
  );
}
