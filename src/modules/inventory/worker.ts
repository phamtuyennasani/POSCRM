import { registerJobHandler } from "@/modules/queue/queue";
import { postSales } from "./sales";
registerJobHandler("stock.sale", async (job) => {
  if (job.branchId) await postSales(job.branchId, 1);
});
