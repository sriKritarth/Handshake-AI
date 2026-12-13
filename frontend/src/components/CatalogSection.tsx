'use client';

import { useState, useMemo, useRef, useEffect, type RefObject } from 'react';
import styles from './CatalogSection.module.css';
import { useCatalog } from '../hooks/useCatalog';
import { formatPrice } from '../api/client';
import { getOptimizedImageUrl, handleImageError } from '../utils/images';
import type { CatalogSku } from '../api/schemas';

const SORT_OPTIONS: Array<{
  value: 'featured' | 'price-asc' | 'price-desc' | 'name-asc';
  label: string;
}> = [
  { value: 'featured', label: 'Featured items' },
  { value: 'price-asc', label: 'Price: Low to high' },
  { value: 'price-desc', label: 'Price: High to low' },
  { value: 'name-asc', label: 'Alphabetical: A to Z' },
];

export interface CatalogSectionProps {
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onSelectProduct: (product: CatalogSku) => void;
  onStartNegotiation: (product: CatalogSku) => void;
}

export function CatalogSection({
  searchInputRef,
  onSelectProduct,
  onStartNegotiation,
}: CatalogSectionProps) {
  const { data: items = [], isLoading, isError, error, refetch } = useCatalog();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'name-asc'>('featured');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [sortMenuOpen]);

  const activeSortLabel = SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label || 'Featured items';

  // Derive unique categories from live catalog data
  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.category && item.category.trim()) {
        set.add(item.category.trim());
      }
    });
    return ['All', ...Array.from(set)];
  }, [items]);

  // Filter and sort items
  const filteredItems = useMemo(() => {
    let result = [...items];

    // Category filter
    if (selectedCategory !== 'All') {
      result = result.filter(
        (item) => item.category?.toLowerCase() === selectedCategory.toLowerCase()
      );
    }

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.sku_code.toLowerCase().includes(q) ||
          (item.description && item.description.toLowerCase().includes(q))
      );
    }

    // Sorting
    if (sortBy === 'price-asc') {
      result.sort((a, b) => a.base_price - b.base_price);
    } else if (sortBy === 'price-desc') {
      result.sort((a, b) => b.base_price - a.base_price);
    } else if (sortBy === 'name-asc') {
      result.sort((a, b) => a.name.localeCompare(b.name));
    }

    return result;
  }, [items, selectedCategory, searchQuery, sortBy]);

  return (
    <section id="collection" className={styles.catalogSection} aria-label="Wholesale collection">
      <div className="wrap">
        <div className={styles.headerBar}>
          <div className={styles.titleArea}>
            <h2>Curated collection</h2>
            <p>
              Direct access to verified wholesale goods with real-time price negotiation
            </p>
          </div>

          <div className={styles.controls}>
            <div className={styles.searchBox}>
              <svg className={styles.searchIcon} viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                ref={searchInputRef as any}
                type="search"
                placeholder="Search products, brands, or categories..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search products"
              />
            </div>

            <div className={styles.sortDropdown} ref={sortDropdownRef}>
              <button
                type="button"
                className={`${styles.sortTrigger} ${sortMenuOpen ? styles.sortTriggerOpen : ''}`}
                onClick={() => setSortMenuOpen((prev) => !prev)}
                aria-label="Sort products"
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
              >
                <span>{activeSortLabel}</span>
                <svg
                  className={`${styles.sortChevron} ${sortMenuOpen ? styles.sortChevronOpen : ''}`}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {sortMenuOpen && (
                <div className={styles.sortMenu} role="listbox" aria-label="Sort options">
                  {SORT_OPTIONS.map((opt) => {
                    const isSelected = sortBy === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`${styles.sortOption} ${isSelected ? styles.sortOptionActive : ''}`}
                        onClick={() => {
                          setSortBy(opt.value);
                          setSortMenuOpen(false);
                        }}
                      >
                        <span>{opt.label}</span>
                        {isSelected && <span aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Categories Bar */}
        <div className={styles.categories} role="tablist" aria-label="Product categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat}
              className={`${styles.categoryPill} ${selectedCategory === cat ? styles.active : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className={styles.grid}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className={styles.skeletonCard} aria-hidden="true">
                <div className={styles.skeletonImage} />
                <div className={styles.skeletonBody}>
                  <div className={styles.skeletonLine} style={{ width: '40%' }} />
                  <div className={styles.skeletonLine} style={{ width: '80%', height: '20px' }} />
                  <div className={styles.skeletonLine} style={{ width: '60%' }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Actionable Error Retry State */}
        {isError && !isLoading && (
          <div className={styles.stateBox} role="alert">
            <h3>We could not load the catalog</h3>
            <p>
              {error instanceof Error
                ? error.message
                : 'We could not connect right now. Please check your internet connection and try again.'}
            </p>
            <button type="button" className={styles.retryBtn} onClick={() => refetch()}>
              Try again
            </button>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !isError && filteredItems.length === 0 && (
          <div className={styles.stateBox}>
            <h3>No products found</h3>
            <p>
              We could not find any products matching your search or filters.
            </p>
            {(searchQuery || selectedCategory !== 'All') && (
              <button
                type="button"
                className={styles.retryBtn}
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                }}
              >
                Clear all filters
              </button>
            )}
          </div>
        )}

        {/* Live Product Grid */}
        {!isLoading && !isError && filteredItems.length > 0 && (
          <div className={styles.grid}>
            {filteredItems.map((item) => {
              const imageUrl = getOptimizedImageUrl(
                item.Image_url,
                600,
                item.name
              );

              return (
                <article key={item.sku_code} className={styles.card}>
                  <div
                    className={styles.imageWrap}
                    onClick={() => onSelectProduct(item)}
                    role="button"
                    tabIndex={0}
                    aria-label={`View details for ${item.name}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectProduct(item);
                      }
                    }}
                  >
                    <img
                      src={imageUrl}
                      alt={item.name}
                      className={styles.productImg}
                      loading="lazy"
                      onError={(e) => handleImageError(e, item.name)}
                    />
                  </div>

                  <div className={styles.cardBody}>
                    <span className={styles.categoryTag}>{item.category || 'General'}</span>
                    <h3
                      className={styles.productTitle}
                      onClick={() => onSelectProduct(item)}
                    >
                      {item.name}
                    </h3>
                    {item.description && (
                      <p className={styles.productDesc}>{item.description}</p>
                    )}

                    <div className={styles.cardFooter}>
                      <div className={styles.priceBlock}>
                        <span className={styles.priceLabel}>Wholesale price</span>
                        <span className={styles.priceValue}>{formatPrice(item.base_price)}</span>
                      </div>

                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.detailsBtn}
                          onClick={() => onSelectProduct(item)}
                        >
                          View details
                        </button>
                        <button
                          type="button"
                          className={styles.offerBtn}
                          onClick={() => onStartNegotiation(item)}
                        >
                          Make an offer
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
