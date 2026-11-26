// ─── Auth ────────────────────────────────────────────────────────────────────
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface User {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  name?: string;
  role?: string;
  organizationId?: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
  organizationSlug: string;
}

export interface RegisterPayload {
  organizationName: string;
  organizationSlug: string;
  fullName: string;
  email: string;
  password: string;
}

// ─── Generic API ─────────────────────────────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface PageMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PageMeta;
}

// ─── Organization ─────────────────────────────────────────────────────────────
export interface OrganizationSettings {
  id?: string;
  businessName?: string;
  name?: string;
  organizationSlug?: string;
  currency?: string;
  baseCurrency?: string;
  address?: string;
  logoUrl?: string;
  timezone?: string;
  allowNegativeStock?: boolean;
  requirePurchaseApproval?: boolean;
  requireSeparationOfDuties?: boolean;
  salesTaxRate?: string;
  maxSalesDiscountPercent?: string;
  phone?: string;
  email?: string;
  taxNumber?: string;
}

// ─── Category ────────────────────────────────────────────────────────────────
export interface Category {
  id: string;
  name: string;
  parentId?: string | null;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Unit ────────────────────────────────────────────────────────────────────
export interface Unit {
  id: string;
  name: string;
  symbol: string;
  abbreviation?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Product ─────────────────────────────────────────────────────────────────
export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  description?: string;
  brand?: string;
  categoryId?: string;
  category?: Category;
  unitId?: string;
  unit?: Unit;
  purchaseCost?: string;
  costPrice?: string;
  sellingPrice?: string;
  wholesalePrice?: string;
  reorderLevel: number | string;
  minimumStock?: string;
  maximumStock?: string | null;
  trackingMode?: 'NONE' | 'BATCH' | 'SERIAL' | 'EXPIRY' | 'BATCH_EXPIRY';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

// ─── Supplier / Customer ─────────────────────────────────────────────────────
export interface Supplier {
  id: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  country?: string;
  taxId?: string;
  notes?: string;
  contactName?: string;
  contactPerson?: string; // legacy alias
  paymentTerms?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  country?: string;
  taxId?: string;
  notes?: string;
  contactName?: string;
  contactPerson?: string; // legacy alias
  paymentTerms?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Warehouse ───────────────────────────────────────────────────────────────
export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address?: string;
  locations: WarehouseLocation[];
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseLocation {
  id: string;
  name: string;
  warehouseId: string;
}

// ─── Inventory ───────────────────────────────────────────────────────────────
export interface InventoryBalance {
  productId: string;
  product: Product;
  warehouseId: string;
  warehouse: Warehouse;
  locationId: string;
  location?: WarehouseLocation;
  onHand: string;
  reserved: string;
  available: string;
}

export interface InventoryMovement {
  id: string;
  type: string;
  productId: string;
  product?: Product;
  warehouseId?: string;
  warehouse?: Warehouse;
  locationId?: string;
  location?: WarehouseLocation;
  quantity: string;
  unitCost?: string;
  reason?: string;
  reference?: string;
  createdAt: string;
}

// ─── Purchase Orders ─────────────────────────────────────────────────────────
export type PurchaseOrderStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'CLOSED';

export interface PurchaseOrderLine {
  id: string;
  productId: string;
  product?: Product;
  quantity: string;
  unitCost: string;
  totalCost?: string;
  receivedQuantity?: string;
}

export interface PurchaseOrder {
  id: string;
  referenceNumber?: string;
  supplierId: string;
  supplier?: Supplier;
  status: PurchaseOrderStatus;
  warehouseId?: string;
  warehouse?: Warehouse;
  orderType?: 'LOCAL' | 'IMPORT';
  procurementType?: 'LOCAL' | 'IMPORT';
  lines?: PurchaseOrderLine[];
  items?: PurchaseOrderLine[];
  subtotal?: string;
  totalAmount?: string;
  notes?: string;
  expectedAt?: string;
  currency?: string;
  exchangeRate?: string;
  freightCost?: string;
  customsCost?: string;
  insuranceCost?: string;
  otherLandedCost?: string;
  originCountry?: string;
  shipmentReference?: string;
  incoterm?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Sales Orders ────────────────────────────────────────────────────────────
export type SalesOrderStatus =
  | 'DRAFT'
  | 'CONFIRMED'
  | 'RESERVED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface SalesOrderLine {
  id: string;
  productId: string;
  product?: Product;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  reservedQuantity?: string;
  dispatchedQuantity?: string;
  fulfilledQuantity?: string;
  remainingQuantity?: string;
}

export interface SalesOrder {
  id: string;
  referenceNumber: string;
  customerId: string;
  customer?: Customer;
  warehouseId: string;
  warehouse?: Warehouse;
  status: SalesOrderStatus;
  lines: SalesOrderLine[];
  subtotal: string;
  taxRate?: string;
  taxAmount?: string;
  discountPercent?: string;
  discountAmount?: string;
  totalAmount: string;
  currency?: string;
  notes?: string;
  deliveryAddress?: string;
  estimatedDeliveryAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerPayment {
  id: string;
  salesOrderId: string;
  amount: string;
  method: string;
  reference?: string;
  createdAt: string;
}

export type DeliveryStatus = 'IN_TRANSIT' | 'DELIVERED' | 'FAILED';

export interface Delivery {
  id: string;
  salesOrderId: string;
  status: DeliveryStatus;
  deliveryAddress?: string;
  carrier?: string;
  driverName?: string;
  driverPhone?: string;
  trackingReference?: string;
  estimatedDeliveryAt?: string;
  proofOfDelivery?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ─── Transfers ───────────────────────────────────────────────────────────────
export type TransferStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'IN_TRANSIT'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED';

export interface Transfer {
  id: string;
  referenceNumber: string;
  sourceWarehouseId: string;
  sourceWarehouse?: Warehouse;
  destinationWarehouseId: string;
  destinationWarehouse?: Warehouse;
  status: TransferStatus;
  lines: TransferLine[];
  items?: TransferLine[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransferLine {
  id: string;
  productId: string;
  product?: Product;
  quantity: string;
  receivedQuantity?: string;
  remainingQuantity?: string;
}

// ─── Returns ─────────────────────────────────────────────────────────────────
export type ReturnStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED' | 'CANCELLED' | 'REVERSED';
export type ReturnType = 'CUSTOMER' | 'SUPPLIER';

export interface Return {
  id: string;
  referenceNumber: string;
  type: ReturnType;
  status: ReturnStatus;
  lines: ReturnLine[];
  items?: ReturnLine[];
  warehouseId?: string;
  warehouse?: Warehouse;
  salesOrderId?: string;
  purchaseOrderId?: string;
  salesOrder?: SalesOrder;
  purchaseOrder?: PurchaseOrder;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnLine {
  id: string;
  productId: string;
  product?: Product;
  locationId?: string;
  location?: WarehouseLocation;
  quantity: string;
}

// ─── Adjustment Requests ─────────────────────────────────────────────────────
export type AdjustmentStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED' | 'CANCELLED' | 'REVERSED';

export interface AdjustmentRequest {
  id: string;
  referenceNumber: string;
  status: AdjustmentStatus;
  lines: AdjustmentLine[];
  items?: AdjustmentLine[];
  warehouseId?: string;
  warehouse?: Warehouse;
  reason: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdjustmentLine {
  id: string;
  productId: string;
  product?: Product;
  locationId?: string;
  location?: WarehouseLocation;
  delta: string;
}

// ─── Stock Counts ────────────────────────────────────────────────────────────
export type StockCountStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'POSTED';

export interface StockCountLine {
  id: string;
  productId: string;
  product?: Product;
  locationId: string;
  location?: WarehouseLocation;
  systemQuantity?: string;
  systemOnHand?: string;
  expectedQuantity?: string;
  countedQuantity?: string | null;
  discrepancy?: string;
  delta?: string;
  variance?: string;
}

export interface StockCount {
  id: string;
  referenceNumber?: string;
  warehouseId: string;
  warehouse?: Warehouse;
  status: StockCountStatus;
  reason: string;
  lines?: StockCountLine[];
  items?: StockCountLine[];
  createdAt: string;
  updatedAt?: string;
}

// ─── Dashboard ───────────────────────────────────────────────────────────────
export interface DashboardData {
  totalProducts?: number;
  totalWarehouses?: number;
  totalOrders?: number;
  totalSalesOrders?: number;
  openOrders?: number;
  totalStock?: number;
  availableQuantity?: string | number;
  outOfStock?: number;
  totalCustomers?: number;
  inventoryValue?: string;
  currency?: string;
  baseCurrency?: string;
  lowStockItems?: number;
  lowStockCount?: number;
  pendingPurchaseOrders?: number;
  pendingSalesOrders?: number;
  inTransitDeliveries?: number;
  overdueDeliveries?: number;
  recentSalesOrders?: SalesOrder[];
  recentPurchaseOrders?: PurchaseOrder[];
}

// ─── Users & Roles ───────────────────────────────────────────────────────────
export interface Role {
  id: string;
  name: string;
  description?: string;
  duties: string[];
  permissions: string[];
  isCustom?: boolean;
  isSystem?: boolean;
  createdAt?: string;
}

export type OrgUserStatus = 'ACTIVE' | 'SUSPENDED' | 'INVITED';

export interface OrgUser {
  id: string;
  email: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  roleId?: string;
  role?: Role;
  status: OrgUserStatus;
  isOwner?: boolean;
  createdAt?: string;
}

// ─── Audit ───────────────────────────────────────────────────────────────────
export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  userId: string;
  userEmail?: string;
  actorName?: string;
  changes?: Record<string, unknown>;
  createdAt: string;
}

// ─── Reports ─────────────────────────────────────────────────────────────────
export interface InventoryValuationItem {
  productId: string;
  product: Product;
  onHand: string;
  reserved?: string;
  available?: string;
  warehouseId?: string;
  warehouse?: Warehouse;
  locationId?: string;
  location?: WarehouseLocation;
  averageCost: string;
  totalValue: string;
}

export interface LowStockItem {
  productId: string;
  product: Product;
  warehouseId: string;
  warehouse: Warehouse;
  available: string;
  onHand?: string;
  reserved?: string;
  locationId?: string;
  location?: WarehouseLocation;
  reorderLevel: number | string;
}

export interface GoodsReceipt {
  id: string;
  purchaseOrderId: string;
  purchaseOrder?: PurchaseOrder;
  status: 'DRAFT' | 'POSTED';
  lines?: GoodsReceiptLine[];
  items?: GoodsReceiptLine[];
  invoiceNumber?: string;
  deliveryNote?: string;
  createdAt?: string;
  receivedAt?: string;
}

export interface GoodsReceiptLine {
  id?: string;
  purchaseOrderItemId?: string;
  productId?: string;
  product?: Product;
  quantity: string;
  unitCost?: string;
  locationId?: string;
  batchNumber?: string;
  expiryDate?: string;
}
