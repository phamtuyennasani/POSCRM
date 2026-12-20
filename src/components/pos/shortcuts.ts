// Chừa F5, F11, F12 và Shift+F10 cho trình duyệt.
export const SHORTCUT_KEYS = [
  "F1",
  "F2",
  "F3",
  "F4",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "Shift+F1",
  "Shift+F2",
  "Shift+F3",
  "Shift+F4",
  "Shift+F6",
  "Shift+F7",
  "Shift+F8",
  "Shift+F9",
  "Alt+1",
  "Alt+2",
] as const;

export type ShortcutKey = (typeof SHORTCUT_KEYS)[number] | "";

export const SHORTCUT_GROUPS = [
  {
    title: "Tại quầy",
    items: [
      ["help", "Phím tắt thu ngân", "F1"],
      ["takeaway", "Bán mang về", "F2"],
      ["showFloor", "Phòng bàn", "Alt+1"],
      ["showMenu", "Thực đơn", "Alt+2"],
      ["menu", "Tìm món", "F3"],
      ["tables", "Tìm bàn", "F4"],
      ["customer", "Chọn khách", "F6"],
      ["app", "Đơn từ app", "F8"],
      ["lock", "Khóa màn hình", "Shift+F2"],
    ],
  },
  {
    title: "Xử lý đơn",
    items: [
      ["discount", "Giảm giá", "F7"],
      ["payment", "Thanh toán", "F9"],
      ["kitchen", "Gửi bếp", "F10"],
      ["history", "Lịch sử gửi bếp", "Shift+F3"],
      ["move", "Chuyển, ghép bàn", "Shift+F4"],
      ["split", "Tách đơn", "Shift+F7"],
      ["print", "In tạm tính", "Shift+F9"],
    ],
  },
] as const satisfies readonly {
  title: string;
  items: readonly [string, string, Exclude<ShortcutKey, "">][];
}[];

export type ShortcutAction = (typeof SHORTCUT_GROUPS)[number]["items"][number][0];
export type Shortcuts = Record<ShortcutAction, ShortcutKey>;

const actions = SHORTCUT_GROUPS.flatMap(({ items }) => [...items]);
export const DEFAULT_SHORTCUTS = Object.fromEntries(
  actions.map(([id, , key]) => [id, key]),
) as Shortcuts;

export function shortcutLabel(action: ShortcutAction, kitchenScreen = true) {
  if (!kitchenScreen && action === "kitchen") return "Chốt món";
  if (!kitchenScreen && action === "history") return "Lịch sử chốt món";
  return actions.find(([id]) => id === action)![1];
}

export function actionFor(keys: Shortcuts, key: ShortcutKey) {
  if (!key) return undefined;
  return actions.find(([id]) => keys[id] === key)?.[0];
}

export function isShortcutKey(key: unknown): key is ShortcutKey {
  return key === "" || SHORTCUT_KEYS.some((value) => value === key);
}

// Không dùng một cấu hình lỗi có thể gọi nhầm lệnh, kể cả khi mở lại trình duyệt.
export function readShortcuts(raw: unknown): Shortcuts {
  if (!raw || typeof raw !== "object") return DEFAULT_SHORTCUTS;
  const saved = raw as Record<string, unknown>;
  const result = { ...DEFAULT_SHORTCUTS };
  const used = new Set<string>();
  for (const [id] of actions) {
    const key = Object.hasOwn(saved, id) ? saved[id] : DEFAULT_SHORTCUTS[id];
    if (!isShortcutKey(key) || (key && used.has(key))) return DEFAULT_SHORTCUTS;
    if (key) used.add(key);
    result[id] = key;
  }
  return result;
}

// Chỉ đổi chỗ sau khi người dùng chấp nhận chuyển phím đang thuộc lệnh khác.
export function assignShortcut(keys: Shortcuts, action: ShortcutAction, key: ShortcutKey) {
  const owner = actionFor(keys, key);
  const next = { ...keys, [action]: key };
  if (owner && owner !== action) next[owner] = keys[action];
  return next;
}

type KeyPress = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

export function shortcutFromEvent(event: KeyPress): ShortcutKey {
  if (event.ctrlKey || event.metaKey || (event.altKey && event.shiftKey)) return "";
  const prefix = event.altKey ? "Alt+" : event.shiftKey ? "Shift+" : "";
  const key = prefix + event.key;
  return isShortcutKey(key) ? key : "";
}
