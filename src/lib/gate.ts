import { AppError } from "./errors";

// Xếp hàng trong tiến trình máy chủ (PosCRM chạy một tiến trình tại quán).

/**
 * Cho tối đa `limit` việc chạy cùng lúc. Việc đến sau chờ theo thứ tự đến; chờ quá `waitMs` thì
 * báo bận, không chạy nữa, để lệnh cũ không chạy muộn sau khi người dùng đã bỏ đi.
 */
export function createGate(limit: number, waitMs: number) {
  let free = limit;
  const waiting: (() => void)[] = [];
  return async function run<T>(job: () => Promise<T>): Promise<T> {
    if (free > 0) free -= 1;
    else
      await new Promise<void>((resolve, reject) => {
        const enter = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(enter), 1);
          reject(new AppError("INTERNAL", "Máy chủ đang bận. Thử lại sau giây lát."));
        }, waitMs);
        waiting.push(enter);
      });
    try {
      return await job();
    } finally {
      // Giao thẳng chỗ cho việc đang chờ lâu nhất, việc mới đến không chen ngang.
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}

type Gate = ReturnType<typeof createGate>;

/** Mỗi khóa chỉ một việc chạy tại một thời điểm; khác khóa thì không chờ nhau. */
export function createKeyedGate(waitMs: number) {
  const gates = new Map<string, { run: Gate; users: number }>();
  return async function run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const gate = gates.get(key) ?? { run: createGate(1, waitMs), users: 0 };
    gates.set(key, gate);
    gate.users += 1;
    try {
      return await gate.run(job);
    } finally {
      gate.users -= 1;
      if (!gate.users) gates.delete(key);
    }
  };
}
