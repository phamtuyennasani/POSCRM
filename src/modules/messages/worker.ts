import { registerJobHandler } from "@/modules/queue/queue";
import { deliver } from "./service";
registerJobHandler("message.send", async (job) => deliver((job.payload as { id: string }).id));
