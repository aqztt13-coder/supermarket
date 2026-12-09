import {
  ArchiveRestore,
  BarChart3,
  Barcode,
  BookOpen,
  Boxes,
  FolderTree,
  LayoutDashboard,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
  Users,
  Vault,
  Wallet,
} from 'lucide-react';
import type { ModuleId } from '../../../shared/types/domain';

const ICON_MAP: Record<ModuleId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  products: Package,
  categories: FolderTree,
  inventory: Boxes,
  purchases: ShoppingBag,
  suppliers: Truck,
  customers: UserCheck,
  sales: Receipt,
  returns: RotateCcw,
  cash_register: Vault,
  expenses: Wallet,
  accounting: BookOpen,
  reports: BarChart3,
  employees: Users,
  printing: Barcode,
  backup: ArchiveRestore,
  settings: Settings,
};

export function ModuleIcon({
  moduleId,
  className = 'h-4 w-4',
}: {
  moduleId: ModuleId;
  className?: string;
}) {
  const Icon = ICON_MAP[moduleId] ?? LayoutDashboard;
  return <Icon className={className} aria-hidden="true" />;
}
