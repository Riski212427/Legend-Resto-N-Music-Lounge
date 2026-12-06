import React, { useState, useMemo } from 'react';
import { Plus, Check, UtensilsCrossed } from 'lucide-react';
import { LEGEND_MENU, MenuItem } from '../data/legendMenu';
import { StoreOrder } from '../data/orderStore';
import { CartItem } from '../App';
import { useTheme } from '../utils/theme';

interface PopularRecommendationsProps {
  allOrders: StoreOrder[];
  menuCatalog?: MenuItem[];
  cart: CartItem[];
  onAddToCart: (item: MenuItem) => void;
  formatRupiah: (val: number) => string;
}

type RecommendationTab = 'terlaris' | 'main_course' | 'beverages' | 'snack';

export const PopularRecommendations: React.FC<PopularRecommendationsProps> = ({
  allOrders,
  menuCatalog,
  cart,
  onAddToCart,
  formatRupiah,
}) => {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState<RecommendationTab>('terlaris');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Compute order frequencies dynamically from real customer order history
  const orderStats = useMemo(() => {
    const countMap = new Map<string, number>();

    allOrders.forEach((order) => {
      if (order.status === 'batal') return;
      order.items.forEach((ci) => {
        const id = ci.menu.id;
        const name = ci.menu.name.toLowerCase().trim();
        if (id) {
          countMap.set(id, (countMap.get(id) || 0) + ci.quantity);
        }
        countMap.set(name, (countMap.get(name) || 0) + ci.quantity);
      });
    });

    return countMap;
  }, [allOrders]);

  // Generate enriched recommended items
  const recommendations = useMemo(() => {
    const sourceCatalog = menuCatalog && menuCatalog.length > 0 ? menuCatalog : LEGEND_MENU;
    const enriched = sourceCatalog.map((menu) => {
      const orderCount = Math.max(
        orderStats.get(menu.id) || 0,
        orderStats.get(menu.name.toLowerCase().trim()) || 0
      );

      const score = orderCount * 12 + (menu.isPopular ? 18 : 0);

      return {
        ...menu,
        orderCount,
        score,
      };
    });

    let filtered = enriched;
    if (activeTab === 'main_course') {
      filtered = enriched.filter((m) => m.category === 'main_course');
    } else if (activeTab === 'beverages') {
      filtered = enriched.filter((m) => m.category === 'beverages');
    } else if (activeTab === 'snack') {
      filtered = enriched.filter((m) => m.category === 'snack' || m.category === 'classic');
    }

    filtered.sort((a, b) => b.score - a.score);
    return filtered.slice(0, 8);
  }, [orderStats, activeTab, menuCatalog]);

  return (
    <section
      className={`px-4 sm:px-6 pt-6 pb-5 border-b transition-colors ${
        isDark ? 'border-neutral-800' : 'border-neutral-200'
      }`}
    >
      {/* Editorial Section Header + Segmented Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-4">
        <div>
          <h2
            className={`text-xl sm:text-2xl font-serif font-semibold tracking-tight ${
              isDark ? 'text-neutral-100' : 'text-neutral-900'
            }`}
          >
            Pilihan Terlaris
          </h2>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
            Hidangan dan minuman yang paling sering dipesan tamu kami
          </p>
        </div>

        {/* Clean Segmented Interactive Filter */}
        <div
          className={`inline-flex items-center gap-1 p-1 rounded-lg overflow-x-auto no-scrollbar max-w-full ${
            isDark ? 'bg-neutral-800/80' : 'bg-neutral-100'
          }`}
        >
          {[
            { id: 'terlaris', label: 'Favorit' },
            { id: 'main_course', label: 'Main Course' },
            { id: 'beverages', label: 'Minuman' },
            { id: 'snack', label: 'Snack' },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as RecommendationTab)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? isDark
                      ? 'bg-neutral-950 text-amber-400 shadow-xs font-semibold'
                      : 'bg-white text-neutral-900 shadow-xs font-semibold'
                    : isDark
                    ? 'text-neutral-400 hover:text-neutral-200'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Horizontal Showcase Rail */}
      <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1 scroll-smooth snap-x snap-mandatory">
        {recommendations.map((item) => {
          const inCartCount = cart
            .filter((c) => c.menu.id === item.id)
            .reduce((sum, c) => sum + c.quantity, 0);
          const hasValidImage = Boolean(item.image) && !failedImages[item.id];
          const metaLabel =
            item.orderCount > 0
              ? `Dipesan ${item.orderCount}×`
              : item.isPopular
              ? 'Favorit'
              : 'Rekomendasi';

          return (
            <article
              key={item.id}
              className={`w-48 sm:w-52 shrink-0 snap-start rounded-xl overflow-hidden flex flex-col justify-between group border transition-transform duration-200 hover:-translate-y-0.5 ${
                isDark
                  ? 'bg-neutral-900 border-neutral-800 hover:border-neutral-700'
                  : 'bg-white border-neutral-200 hover:border-neutral-300'
              }`}
            >
              {/* Clean 4:3 Media — zero badge clutter */}
              <div
                className={`relative aspect-[4/3] w-full overflow-hidden flex items-center justify-center ${
                  isDark ? 'bg-neutral-800/80' : 'bg-neutral-100'
                }`}
              >
                {hasValidImage ? (
                  <img
                    src={item.image}
                    alt={item.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                    }
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1.5 px-3 text-center">
                    <UtensilsCrossed
                      className={`w-6 h-6 stroke-[1.25] ${
                        isDark ? 'text-neutral-600' : 'text-neutral-400'
                      }`}
                    />
                    <span
                      className={`text-[11px] line-clamp-1 ${
                        isDark ? 'text-neutral-500' : 'text-neutral-500'
                      }`}
                    >
                      {item.subCategory || 'Legend Lounge'}
                    </span>
                  </div>
                )}
              </div>

              {/* Content Body */}
              <div className="p-3 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div
                    className={`flex items-center gap-1.5 text-[11px] truncate ${
                      isDark ? 'text-neutral-400' : 'text-neutral-500'
                    }`}
                  >
                    <span
                      className={
                        isDark ? 'text-amber-400 font-medium' : 'text-amber-700 font-medium'
                      }
                    >
                      {metaLabel}
                    </span>
                    {item.subCategory && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{item.subCategory}</span>
                      </>
                    )}
                  </div>
                  <h3
                    className={`text-sm font-semibold line-clamp-1 mt-0.5 ${
                      isDark ? 'text-neutral-100' : 'text-neutral-900'
                    }`}
                  >
                    {item.name}
                  </h3>
                </div>

                {/* Price & Single-Line Action */}
                <div
                  className={`flex items-center justify-between gap-2 pt-2 border-t border-dashed ${
                    isDark ? 'border-neutral-800' : 'border-neutral-200'
                  }`}
                >
                  <span
                    className={`text-xs font-semibold font-mono tabular-nums ${
                      isDark ? 'text-neutral-100' : 'text-neutral-900'
                    }`}
                  >
                    {formatRupiah(item.price)}
                  </span>

                  <button
                    type="button"
                    onClick={() => onAddToCart(item)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition-colors duration-150 active:scale-[0.98] cursor-pointer ${
                      inCartCount > 0
                        ? 'bg-amber-500 text-neutral-950 hover:bg-amber-400'
                        : isDark
                        ? 'bg-neutral-800 hover:bg-amber-500 text-neutral-100 hover:text-neutral-950'
                        : 'bg-neutral-900 hover:bg-amber-500 text-white hover:text-neutral-950'
                    }`}
                    title={`Pesan ${item.name}`}
                  >
                    {inCartCount > 0 ? (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span className="tabular-nums">{inCartCount}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Pesan</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
