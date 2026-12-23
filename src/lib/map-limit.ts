/** Số chi nhánh đọc cùng lúc khi xem gộp. Chuỗi trăm chi nhánh mà đọc hết một lượt thì giành hết kết nối của thu ngân. */
const AT_ONCE = 5;

/** Như Promise.all(items.map(work)) nhưng mỗi lúc chỉ chạy vài việc, giữ đúng thứ tự kết quả. */
export async function mapLimit<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
  limit = AT_ONCE,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
}
