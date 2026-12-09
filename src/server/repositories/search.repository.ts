import { APP_MODULES } from '../../shared/constants/modules';
import type { SearchResultItem } from '../../shared/types/domain';
import { formatIQD, normalizeSearchQuery } from '../../shared/utils/formatters';
import type { DatabaseAdapter } from '../database/types';

export class SearchRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public search(rawQuery: string): SearchResultItem[] {
    const query = normalizeSearchQuery(rawQuery);
    if (!query) {
      return [];
    }

    const results: SearchResultItem[] = [];
    const lowerQuery = query.toLowerCase();

    // 1. Search navigation modules in Arabic
    for (const mod of APP_MODULES) {
      if (
        mod.titleAr.toLowerCase().includes(lowerQuery) ||
        mod.descriptionAr.toLowerCase().includes(lowerQuery)
      ) {
        results.push({
          id: `mod:${mod.id}`,
          category: 'module',
          categoryLabelAr: 'وحدة في النظام',
          titleAr: mod.titleAr,
          subtitleAr: mod.descriptionAr,
          targetModule: mod.id,
        });
      }
    }

    const likePattern = `%${query}%`;

    // 2. Search products by name, SKU, brand, manufacturer, or any registered barcode
    const products = this.db.all<{
      id: number;
      name_ar: string;
      sku: string;
      sale_price_iqd: number;
      current_stock_qty: number;
      unit_symbol_ar: string;
    }>(
      `SELECT p.id, p.name_ar, p.sku, p.sale_price_iqd, p.current_stock_qty, u.symbol_ar AS unit_symbol_ar
       FROM products p
       INNER JOIN units u ON u.id = p.base_unit_id
       WHERE p.is_active = 1 AND (
         p.name_ar LIKE ?
         OR p.sku LIKE ?
         OR COALESCE(p.brand, '') LIKE ?
         OR COALESCE(p.manufacturer, '') LIKE ?
         OR EXISTS (
           SELECT 1 FROM product_barcodes pb
           WHERE pb.product_id = p.id AND pb.barcode LIKE ?
         )
       )
       ORDER BY p.name_ar ASC
       LIMIT 6;`,
      [likePattern, likePattern, likePattern, likePattern, likePattern]
    );
    for (const p of products) {
      results.push({
        id: `prod:${p.id}`,
        category: 'product',
        categoryLabelAr: 'منتج',
        titleAr: p.name_ar,
        subtitleAr: `الرمز: ${p.sku} · السعر: ${formatIQD(p.sale_price_iqd)} · الرصيد: ${p.current_stock_qty} ${p.unit_symbol_ar}`,
        targetModule: 'products',
      });
    }

    // 3. Search customers
    const customers = this.db.all<{ id: number; name_ar: string; phone: string | null }>(
      `SELECT id, name_ar, phone
       FROM customers
       WHERE is_active = 1 AND (name_ar LIKE ? OR COALESCE(phone, '') LIKE ?)
       ORDER BY name_ar ASC
       LIMIT 5;`,
      [likePattern, likePattern]
    );
    for (const c of customers) {
      results.push({
        id: `cust:${c.id}`,
        category: 'customer',
        categoryLabelAr: 'عميل',
        titleAr: c.name_ar,
        subtitleAr: c.phone ? `الهاتف: ${c.phone}` : 'عميل مسجل',
        targetModule: 'customers',
      });
    }

    // 4. Search suppliers
    const suppliers = this.db.all<{
      id: number;
      code: string;
      name_ar: string;
      company_name: string | null;
      phone: string | null;
    }>(
      `SELECT id, code, name_ar, company_name, phone
       FROM suppliers
       WHERE is_active = 1 AND (
         name_ar LIKE ?
         OR code LIKE ?
         OR COALESCE(company_name, '') LIKE ?
         OR COALESCE(phone, '') LIKE ?
       )
       ORDER BY name_ar ASC
       LIMIT 5;`,
      [likePattern, likePattern, likePattern, likePattern]
    );
    for (const s of suppliers) {
      results.push({
        id: `sup:${s.id}`,
        category: 'supplier',
        categoryLabelAr: 'مورد',
        titleAr: s.name_ar,
        subtitleAr: [s.code, s.company_name, s.phone ? `هاتف: ${s.phone}` : null]
          .filter(Boolean)
          .join(' · '),
        targetModule: 'suppliers',
      });
    }

    // 5. Search purchase invoices
    const purchaseInvoices = this.db.all<{
      id: number;
      invoice_number: string;
      supplier_invoice_number: string | null;
      total_iqd: number;
    }>(
      `SELECT id, invoice_number, supplier_invoice_number, total_iqd
       FROM purchase_invoices
       WHERE invoice_number LIKE ? OR COALESCE(supplier_invoice_number, '') LIKE ?
       ORDER BY id DESC
       LIMIT 5;`,
      [likePattern, likePattern]
    );
    for (const pinv of purchaseInvoices) {
      results.push({
        id: `pinv:${pinv.id}`,
        category: 'invoice',
        categoryLabelAr: 'فاتورة مشتريات',
        titleAr: pinv.invoice_number,
        subtitleAr: `الإجمالي: ${formatIQD(pinv.total_iqd)}${
          pinv.supplier_invoice_number ? ` · مرجع: ${pinv.supplier_invoice_number}` : ''
        }`,
        targetModule: 'purchases',
      });
    }

    // 6. Search sales invoices
    const invoices = this.db.all<{
      id: number;
      invoice_number: string;
      customer_name_snapshot: string | null;
      total_iqd: number;
    }>(
      `SELECT id, invoice_number, customer_name_snapshot, total_iqd
       FROM sales_invoices
       WHERE invoice_number LIKE ? OR COALESCE(customer_name_snapshot, '') LIKE ?
       ORDER BY id DESC
       LIMIT 5;`,
      [likePattern, likePattern]
    );
    for (const inv of invoices) {
      results.push({
        id: `inv:${inv.id}`,
        category: 'invoice',
        categoryLabelAr: 'فاتورة مبيعات',
        titleAr: inv.invoice_number,
        subtitleAr: `${inv.customer_name_snapshot || 'عميل نقدي'} · الإجمالي: ${formatIQD(inv.total_iqd)}`,
        targetModule: 'sales',
      });
    }

    // 7. Search sales returns
    const returns = this.db.all<{
      id: number;
      return_number: string;
      refund_total_iqd: number;
    }>(
      `SELECT id, return_number, refund_total_iqd
       FROM sales_returns
       WHERE return_number LIKE ? OR COALESCE(reason, '') LIKE ?
       ORDER BY id DESC
       LIMIT 4;`,
      [likePattern, likePattern]
    );
    for (const ret of returns) {
      results.push({
        id: `ret:${ret.id}`,
        category: 'invoice',
        categoryLabelAr: 'مرتجع مبيعات',
        titleAr: ret.return_number,
        subtitleAr: `قيمة المرتجع: ${formatIQD(ret.refund_total_iqd)}`,
        targetModule: 'returns',
      });
    }

    // 8. Search posted expenses
    const expenses = this.db.all<{
      id: number;
      expense_number: string;
      category_name_ar: string;
      description_ar: string | null;
      amount_iqd: number;
    }>(
      `SELECT id, expense_number, category_name_ar, description_ar, amount_iqd
       FROM expenses
       WHERE status = 'posted' AND (
         expense_number LIKE ? OR category_name_ar LIKE ? OR COALESCE(description_ar, '') LIKE ?
       )
       ORDER BY id DESC
       LIMIT 4;`,
      [likePattern, likePattern, likePattern]
    );
    for (const exp of expenses) {
      results.push({
        id: `exp:${exp.id}`,
        category: 'invoice',
        categoryLabelAr: 'مصروف تشغيلي',
        titleAr: `${exp.expense_number} · ${exp.category_name_ar}`,
        subtitleAr: `${exp.description_ar || exp.category_name_ar} · ${formatIQD(exp.amount_iqd)}`,
        targetModule: 'expenses',
      });
    }

    // 9. Search customer receipts
    const receipts = this.db.all<{
      id: number;
      receipt_number: string;
      customer_name_ar: string;
      amount_iqd: number;
    }>(
      `SELECT cr.id, cr.receipt_number, c.name_ar AS customer_name_ar, cr.amount_iqd
       FROM customer_receipts cr
       INNER JOIN customers c ON c.id = cr.customer_id
       WHERE cr.receipt_number LIKE ? OR c.name_ar LIKE ?
       ORDER BY cr.id DESC
       LIMIT 4;`,
      [likePattern, likePattern]
    );
    for (const rcp of receipts) {
      results.push({
        id: `rcp:${rcp.id}`,
        category: 'customer',
        categoryLabelAr: 'سند قبض عميل',
        titleAr: rcp.receipt_number,
        subtitleAr: `${rcp.customer_name_ar} · ${formatIQD(rcp.amount_iqd)}`,
        targetModule: 'customers',
      });
    }

    return results.slice(0, 14);
  }
}
