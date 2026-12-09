import type {
  CategoryRecord,
  ProductBarcodeRecord,
  ProductDetailRecord,
  ProductListItem,
  UnitRecord,
} from '../../shared/types/catalog';
import type { UserProfile } from '../../shared/types/domain';
import type {
  CreateCategoryInput,
  CreateProductInput,
  ProductBarcodeInput,
  UpdateCategoryInput,
  UpdateProductInput,
  UploadProductImageInput,
} from '../../shared/validation/catalog.schema';
import type { DataPaths } from '../config/paths';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { CategoryRepository } from '../repositories/category.repository';
import { InventoryRepository } from '../repositories/inventory.repository';
import { ProductRepository, type ProductListFilters } from '../repositories/product.repository';
import { UnitRepository } from '../repositories/unit.repository';
import { assertPermission } from '../security/permissions';
import { AuthServiceError } from './auth.service';
import { LocalMediaService } from './media.service';

export class CatalogService {
  private readonly categoryRepo: CategoryRepository;
  private readonly unitRepo: UnitRepository;
  private readonly productRepo: ProductRepository;
  private readonly inventoryRepo: InventoryRepository;
  private readonly auditRepo: AuditRepository;
  private readonly mediaService: LocalMediaService;

  constructor(private readonly db: DatabaseAdapter, paths: DataPaths) {
    this.categoryRepo = new CategoryRepository(db);
    this.unitRepo = new UnitRepository(db);
    this.productRepo = new ProductRepository(db);
    this.inventoryRepo = new InventoryRepository(db);
    this.auditRepo = new AuditRepository(db);
    this.mediaService = new LocalMediaService(paths);
  }

  // Units
  public listUnits(): UnitRecord[] {
    return this.unitRepo.listAll();
  }

  // Categories
  public listCategories(options?: { status?: 'active' | 'archived' | 'all'; search?: string }): CategoryRecord[] {
    return this.categoryRepo.list(options);
  }

  public createCategory(input: CreateCategoryInput, actor: UserProfile): CategoryRecord {
    assertPermission(actor, 'categories.manage', 'ليست لديك صلاحية إدارة التصنيفات.');
    const created = this.categoryRepo.create(input, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'category.create',
      actionLabelAr: 'إضافة تصنيف',
      moduleCode: 'products',
      entityType: 'categories',
      entityId: String(created.id),
      summaryAr: `تمت إضافة التصنيف "${created.nameAr}"`,
      after: { nameAr: created.nameAr, parentId: created.parentId, isActive: created.isActive },
    });
    return created;
  }

  public updateCategory(id: number, input: UpdateCategoryInput, actor: UserProfile): CategoryRecord {
    assertPermission(actor, 'categories.manage', 'ليست لديك صلاحية تعديل التصنيفات.');
    const updated = this.categoryRepo.update(id, input, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'category.update',
      actionLabelAr: 'تعديل تصنيف',
      moduleCode: 'products',
      entityType: 'categories',
      entityId: String(updated.id),
      summaryAr: `تم تحديث التصنيف "${updated.nameAr}"`,
      after: { nameAr: updated.nameAr, parentId: updated.parentId, isActive: updated.isActive },
    });
    return updated;
  }

  public setCategoryArchived(id: number, archived: boolean, actor: UserProfile): CategoryRecord {
    assertPermission(actor, 'categories.manage', 'ليست لديك صلاحية أرشفة أو استعادة التصنيفات.');
    const updated = this.categoryRepo.setArchived(id, archived, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: archived ? 'category.archive' : 'category.restore',
      actionLabelAr: archived ? 'أرشفة تصنيف' : 'استعادة تصنيف',
      moduleCode: 'products',
      entityType: 'categories',
      entityId: String(updated.id),
      summaryAr: `${archived ? 'تمت أرشفة' : 'تمت استعادة'} التصنيف "${updated.nameAr}"`,
      before: { isActive: archived },
      after: { isActive: !archived },
    });
    return updated;
  }

  // Products
  public listProducts(filters?: ProductListFilters): ProductListItem[] {
    return this.productRepo.list(filters);
  }

  public getProductDetail(id: number): ProductDetailRecord {
    const base = this.productRepo.findById(id);
    if (!base) {
      throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    return {
      ...base,
      barcodes: this.productRepo.getBarcodes(id),
      unitConversions: this.productRepo.getUnitConversions(id),
      batches: this.inventoryRepo.listBatches({ productId: id, filter: 'all' }),
      recentMovements: this.inventoryRepo.listMovements({ productId: id, limit: 25 }),
    };
  }

  public findProductByBarcode(barcode: string): ProductDetailRecord | null {
    const found = this.productRepo.findByBarcode(barcode);
    if (!found) return null;
    return this.getProductDetail(found.id);
  }

  public generateInternalBarcode(): string {
    return this.productRepo.generateUniqueInternalBarcode();
  }

  public createProduct(input: CreateProductInput, actor: UserProfile): ProductDetailRecord {
    assertPermission(actor, 'products.create', 'ليست لديك صلاحية إضافة منتجات جديدة.');
    const createdId = this.db.transaction(() => {
      const product = this.productRepo.create(input, actor.id);

      if (input.openingStock && input.openingStock.quantity > 0 && product.trackInventory) {
        this.inventoryRepo.applyStockMutation(
          {
            productId: product.id,
            movementType: 'opening',
            quantity: input.openingStock.quantity,
            unitCostIqd: input.openingStock.unitCostIqd ?? input.costPriceIqd,
            batchNumber: input.openingStock.batchNumber ?? null,
            expiryDate: input.openingStock.expiryDate ?? null,
            reasonAr: 'رصيد افتتاحي عند إنشاء المنتج',
            notes: input.openingStock.notes ?? null,
          },
          actor,
          { referenceType: 'product_opening', referenceId: product.id }
        );
      }

      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'product.create',
        actionLabelAr: 'إضافة منتج',
        moduleCode: 'products',
        entityType: 'products',
        entityId: String(product.id),
        summaryAr: `تمت إضافة المنتج "${product.nameAr}" (${product.sku})`,
        after: {
          sku: product.sku,
          nameAr: product.nameAr,
          costPriceIqd: product.costPriceIqd,
          salePriceIqd: product.salePriceIqd,
          wholesalePriceIqd: product.wholesalePriceIqd,
        },
      });

      return product.id;
    });

    return this.getProductDetail(createdId);
  }

  public updateProduct(
    id: number,
    input: UpdateProductInput,
    actor: UserProfile
  ): ProductDetailRecord {
    assertPermission(actor, 'products.edit', 'ليست لديك صلاحية تعديل بيانات المنتجات.');
    const before = this.productRepo.findById(id);
    const updated = this.productRepo.update(id, input, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'product.update',
      actionLabelAr: 'تعديل منتج',
      moduleCode: 'products',
      entityType: 'products',
      entityId: String(updated.id),
      summaryAr: `تم تحديث بيانات المنتج "${updated.nameAr}" (${updated.sku})`,
      before: before
        ? {
            nameAr: before.nameAr,
            costPriceIqd: before.costPriceIqd,
            salePriceIqd: before.salePriceIqd,
            wholesalePriceIqd: before.wholesalePriceIqd,
            minStockQty: before.minStockQty,
            isActive: before.isActive,
          }
        : null,
      after: {
        nameAr: updated.nameAr,
        costPriceIqd: updated.costPriceIqd,
        salePriceIqd: updated.salePriceIqd,
        wholesalePriceIqd: updated.wholesalePriceIqd,
        minStockQty: updated.minStockQty,
        isActive: updated.isActive,
      },
    });
    return this.getProductDetail(updated.id);
  }

  public setProductArchived(id: number, archived: boolean, actor: UserProfile): ProductDetailRecord {
    assertPermission(actor, 'products.archive', 'ليست لديك صلاحية أرشفة أو استعادة المنتجات.');
    const updated = this.productRepo.setArchived(id, archived, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: archived ? 'product.archive' : 'product.restore',
      actionLabelAr: archived ? 'أرشفة منتج' : 'استعادة منتج',
      moduleCode: 'products',
      entityType: 'products',
      entityId: String(updated.id),
      summaryAr: `${archived ? 'تمت أرشفة' : 'تمت استعادة'} المنتج "${updated.nameAr}"`,
      before: { isActive: archived },
      after: { isActive: !archived },
    });
    return this.getProductDetail(updated.id);
  }

  public addProductBarcode(
    productId: number,
    input: ProductBarcodeInput,
    actor: UserProfile
  ): ProductBarcodeRecord[] {
    assertPermission(actor, 'products.edit', 'ليست لديك صلاحية تعديل باركودات المنتجات.');
    const list = this.productRepo.addBarcode(productId, input, actor.id);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'product.barcode_add',
      actionLabelAr: 'إضافة باركود',
      moduleCode: 'products',
      entityType: 'products',
      entityId: String(productId),
      summaryAr: `تم تسجيل الباركود "${input.barcode.trim()}" للمنتج رقم ${productId}`,
      after: { barcode: input.barcode.trim() },
    });
    return list;
  }

  public removeProductBarcode(
    productId: number,
    barcodeId: number,
    actor: UserProfile
  ): ProductBarcodeRecord[] {
    assertPermission(actor, 'products.edit', 'ليست لديك صلاحية حذف باركودات المنتجات.');
    const list = this.productRepo.removeBarcode(productId, barcodeId);
    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'product.barcode_remove',
      actionLabelAr: 'حذف باركود',
      moduleCode: 'products',
      entityType: 'products',
      entityId: String(productId),
      summaryAr: `تم حذف باركود من المنتج رقم ${productId}`,
      before: { barcodeId },
    });
    return list;
  }

  public uploadProductImage(
    productId: number,
    input: UploadProductImageInput,
    actor: UserProfile
  ): ProductDetailRecord {
    assertPermission(actor, 'products.edit', 'ليست لديك صلاحية تعديل صور المنتجات.');
    const product = this.productRepo.findById(productId);
    if (!product) {
      throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    const previousFile = this.productRepo.getRawImageFilename(productId);
    const savedFilename = this.mediaService.saveProductImage(input);

    try {
      this.productRepo.setImagePath(productId, savedFilename, actor.id);
    } catch (error) {
      this.mediaService.deleteProductImage(savedFilename);
      throw error;
    }

    if (previousFile) {
      this.mediaService.deleteProductImage(previousFile);
    }

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'product.image_update',
      actionLabelAr: 'تحديث صورة منتج',
      moduleCode: 'products',
      entityType: 'products',
      entityId: String(productId),
      summaryAr: `تم حفظ صورة محلية للمنتج "${product.nameAr}"`,
    });

    return this.getProductDetail(productId);
  }

  public removeProductImage(productId: number, actor: UserProfile): ProductDetailRecord {
    assertPermission(actor, 'products.edit', 'ليست لديك صلاحية حذف صور المنتجات.');
    const product = this.productRepo.findById(productId);
    if (!product) {
      throw new AuthServiceError('المنتج غير موجود.', 404, 'PRODUCT_NOT_FOUND');
    }
    const previousFile = this.productRepo.getRawImageFilename(productId);
    this.productRepo.setImagePath(productId, null, actor.id);
    if (previousFile) {
      this.mediaService.deleteProductImage(previousFile);
    }
    return this.getProductDetail(productId);
  }

  public resolveProductImageFile(filename: string) {
    return this.mediaService.resolveProductImageFile(filename);
  }
}
