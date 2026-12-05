import { useEffect, useMemo, useState } from 'react';
import { DataActions } from '../components/DataActions';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { matchesSearch } from '../store/companyList';
import { productsCsv } from '../store/exportCsv';
import { productFields } from '../store/filterFields';
import { applyFilters, canClear, clearAll } from '../store/filters';
import { activeCatalog, billingTag, firstDir, PRODUCT_COLUMNS, type ProductSortKey, priceLabel, productUse, sortProducts } from '../store/productList';
import { curOf, money, moneyExact, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { usePageFilters } from '../store/usePageFilters';

/**
 * Products (CD-539, board C-Products): the catalog, with its billing, price excl. VAT, VAT and how
 * much each product is used: open opportunities that have it and opportunities won with it this
 * calendar year. Billing, Price and Status are the pinned filters (Price is the At least / At most
 * range it was; Status is Active until Archived or All is picked, Aleksandar's CD-539 local check);
 * "+ Filter" adds the others. The top bar search filters the table. Rows are in the order they
 * were added until a header sorts them. A row opens the product for editing; an archived one carries
 * an Archived tag. As on Contacts, no summary line or count: New product and ⋯ sit on the filters' row.
 */
export function Products() {
  const { s, set, openProduct } = useStore();
  const today = todayIso(s.workspace.timezone);
  const use = useMemo(() => productUse(s.leads, (id) => s.dealLines[id] ?? [], today), [s, today]);
  const fields = useMemo(() => productFields(s, { open: (c) => use.get(c.id)?.open ?? 0, won: (c) => use.get(c.id)?.wonThisYear ?? 0 }), [s, use]);
  const [filters, setFilters] = usePageFilters('products', clearAll(fields));
  const [sort, setSort] = useState<{ key: ProductSortKey; dir: 1 | -1 } | null>(null);
  // The search belongs to this page: leaving it clears the top bar.
  useEffect(() => () => set({ listSearch: '' }), [set]);

  const cur = curOf(s);
  const fmt = { money: (n: number) => money(n, cur), exact: (n: number) => moneyExact(n, cur) };
  const all = s.catalog;
  // Nothing to sell yet: no product, or only archived ones while the filters are as they start.
  const nothingYet = all.length === 0 || (activeCatalog(s).length === 0 && !canClear(fields, filters) && !s.listSearch.trim());
  const filtered = applyFilters(all, fields, filters, { today, fiscalMonth: s.workspace.fiscalMonth }).filter((c) => matchesSearch(s.listSearch, [c.name, c.description, c.unit]));
  const rows = sortProducts(filtered, use, sort);
  const toggle = (key: ProductSortKey) => setSort((cur) => (cur?.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: firstDir(key) }));
  const clear = () => {
    setFilters(clearAll(fields));
    set({ listSearch: '' });
  };
  const newProduct = () => openProduct(null);

  return (
    <Screen title="Products">
      <div className="ov-fbar top cl-bar">
        <FilterRow fields={fields} value={filters} onChange={setFilters} />
        <span className="cl-actions">
          <button type="button" className="gs-btn primary cl-new" data-testid="products-new" onClick={newProduct}>
            New product
          </button>
          <DataActions type="products" count={rows.length} exportCsv={() => productsCsv(rows)} />
        </span>
      </div>

      <section className="gs-glass cl-card">
        {nothingYet ? (
          <div className="cl-empty" data-testid="products-empty">
            <span>No products yet. Add what you sell so opportunities can use it.</span>
            <button type="button" className="gs-btn primary" onClick={newProduct}>
              New product
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="cl-empty" data-testid="products-no-match">
            <span>No products match these filters.</span>
            <button type="button" className="cl-link" onClick={clear}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="cl-scroll">
            <table className="cl-table pr-table" data-testid="products-table">
              <thead>
                <tr>
                  {PRODUCT_COLUMNS.map((col) => {
                    const on = sort?.key === col.key;
                    return (
                      <th key={col.key} className={col.num ? 'num' : undefined} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                        <button type="button" className={'cl-sort' + (on ? ' on' : '')} data-testid={`products-sort-${col.key}`} onClick={() => toggle(col.key)}>
                          {col.label}
                          {on && <span aria-hidden="true">{sort.dir === 1 ? '↑' : '↓'}</span>}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const tag = billingTag(c.frequency);
                  const price = priceLabel(c, fmt);
                  const u = use.get(c.id);
                  return (
                    <tr key={c.id} className={'cl-row' + (c.archived ? ' pr-archived' : '')} data-testid="product-row" onClick={() => openProduct(c.id)}>
                      <td>
                        {/* The row opens the product; the button is there for keyboards. */}
                        <button type="button" className="pr-name" onClick={(e) => (e.stopPropagation(), openProduct(c.id))}>
                          <span className="pr-title">
                            <b>{c.name}</b>
                            {c.archived && (
                              <span className="gs-badge amber" data-testid="product-archived">
                                Archived
                              </span>
                            )}
                          </span>
                          {c.description && <span className="cl-sub">{c.description}</span>}
                        </button>
                      </td>
                      <td>
                        <span className={'gs-badge' + (tag.tone === 'grey' ? '' : ' ' + tag.tone)} data-testid="product-billing">
                          {tag.label}
                        </span>
                      </td>
                      <td className="num" data-testid="product-price">
                        <b>{price.amount}</b>
                        {price.unit && <span className="pr-unit"> {price.unit}</span>}
                      </td>
                      <td className="num">{c.vat}%</td>
                      <td className="num" data-testid="product-open">
                        {u?.open ?? 0}
                      </td>
                      <td className="num" data-testid="product-won">
                        {u?.wonThisYear ?? 0}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Screen>
  );
}
