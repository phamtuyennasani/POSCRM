import "server-only";
// Nạp mọi bộ xử lý việc nền. Thêm loại việc mới thì import ở đây.
import "@/modules/printing/print-service";
import "@/modules/einvoice/service";
import "@/modules/system/backup-job";
import "@/modules/inventory/worker";
import "@/modules/messages/worker";
