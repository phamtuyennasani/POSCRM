// Kiểu dữ liệu dùng chung cho các trang thực đơn ở phần quản lý.
export interface CategoryRow {
  id: string;
  name: string;
  parentId: string | null;
  stationId: string | null;
  stationName: string | null;
  sortOrder: number;
  active: boolean;
  productCount: number;
}

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  kind: string;
  unit: string;
  price: number;
  byWeight: boolean;
  taxRate: string;
  categoryId: string;
  categoryName: string;
  stationId: string | null;
  stationName: string | null;
  active: boolean;
  soldOut: boolean;
  variantCount: number;
}

export interface Option {
  id: string;
  name: string;
}

export interface ProductDetail {
  id?: string;
  code: string;
  name: string;
  categoryId: string;
  kind: "NORMAL" | "COMBO";
  unit: string;
  price: number;
  byWeight: boolean;
  taxRate: string;
  alcoholTobacco: boolean;
  stationId: string | null;
  description: string | null;
  barcode: string | null;
  active: boolean;
  soldOut?: boolean;
  variants: { id?: string; name: string; code?: string | null; price: number; active: boolean }[];
  modifierGroupIds: string[];
  noteGroupIds: string[];
  tags: string[];
  image: string | null | undefined;
  combo: {
    items: { productId: string; variantId?: string | null; quantity: number }[];
    groups: {
      name: string;
      minSelect: number;
      maxSelect: number;
      items: { productId: string; variantId?: string | null; extraPrice: number }[];
    }[];
  };
}

/** Danh sách nhóm món dạng cây, mỗi dòng kèm độ sâu để thụt lề trong ô chọn. */
export function categoryOptions(
  categories: CategoryRow[],
): { id: string; label: string; depth: number }[] {
  const out: { id: string; label: string; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const c of categories.filter((x) => x.parentId === parentId)) {
      out.push({
        id: c.id,
        label: `${"— ".repeat(depth)}${c.name}${c.active ? "" : " (ngừng)"}`,
        depth,
      });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function emptyProduct(
  categoryId: string,
  kind: "NORMAL" | "COMBO" = "NORMAL",
): ProductDetail {
  return {
    code: "",
    name: "",
    categoryId,
    kind,
    unit: kind === "COMBO" ? "set" : "phần",
    price: 0,
    byWeight: false,
    taxRate: "DEFAULT",
    alcoholTobacco: false,
    stationId: null,
    description: null,
    barcode: null,
    active: true,
    variants: [],
    modifierGroupIds: [],
    noteGroupIds: [],
    tags: [],
    image: null,
    combo: { items: [], groups: [] },
  };
}
