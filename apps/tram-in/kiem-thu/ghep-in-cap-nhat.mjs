// Kiểm thử trạm đã cài thành dịch vụ trên Windows thật (.github/workflows/tram-in.yml chạy sau khi cài): ghép với
// một máy chủ giả, tự cập nhật, in qua bộ in của Windows, rồi đo bộ nhớ và số luồng.
//   node kiem-thu/ghep-in-cap-nhat.mjs <thư mục bản mới>   cần TRAM_IN_MAY_IN và TRAM_IN_GIAY
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

// Hiện lý do ngay ở trang kết quả của GitHub.
process.on("uncaughtException", (e) => {
  console.log(`::error::${e.stack.replaceAll("\n", "%0A")}`);
  process.exit(1);
});

const newDir = process.argv[2];
const printer = process.env.TRAM_IN_MAY_IN;
const paper = process.env.TRAM_IN_GIAY;
const release = JSON.parse(fs.readFileSync(path.join(newDir, "ban.json"), "utf8"));
const installed = path.join(process.env.ProgramFiles, "PosCRM", "TramIn", "TramIn.exe");
const page = "http://127.0.0.1:17600";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const powershell = (script) =>
  execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
async function until(what, seconds, ok) {
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) {
    const value = await ok().catch(() => false);
    if (value) {
      console.log(`Đạt: ${what} (${((Date.now() - started) / 1000).toFixed(1)} giây)`);
      return value;
    }
    await sleep(250);
  }
  const status = await fetch(`${page}/api/trang-thai`).then((r) => r.text(), String);
  throw new Error(`Không đạt: ${what}\n${status}`);
}
const status = () => fetch(`${page}/api/trang-thai`).then((r) => r.json());
const processes = () =>
  JSON.parse(
    powershell(
      `ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter "Name='TramIn.exe'" | % { $p = Get-Process -Id $_.ProcessId; ` +
        `[pscustomobject]@{ pid = $_.ProcessId; session = $_.SessionId; ws = $p.WorkingSet64; private = $p.PrivateMemorySize64; ` +
        `threads = $p.Threads.Count; handles = $p.HandleCount; cpu = $p.TotalProcessorTime.TotalMilliseconds } })`,
    ),
  );

const tickets = [];
const results = new Map();
let offered = null;
const shop = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    const send = (v) => res.end(JSON.stringify(v));
    switch (req.url) {
      case "/api/tram-in/ghep":
        return send({ key: "khoa-thu", agent: "Quầy", branch: "Chi nhánh thử" });
      case "/api/tram-in/lay":
        for (let i = 0; i < 20 && !tickets.length; i++) await sleep(100);
        return send({
          tickets: tickets.splice(0),
          scan: false,
          agent: "Quầy",
          branch: "Chi nhánh thử",
          release: offered,
        });
      case "/api/tram-in/ket-qua":
        for (const r of JSON.parse(raw).results) results.set(r.key, r);
        return send({ ok: true });
      case "/api/tram-in/bo-cai":
        return fs.createReadStream(path.join(newDir, "TramIn.exe")).pipe(res);
      default:
        res.statusCode = 404;
        return send({});
    }
  });
});
await new Promise((r) => shop.listen(0, "127.0.0.1", r));

async function print(key) {
  const data = Buffer.concat([
    Buffer.from([0x1b, 0x40, 0, 0xff]),
    Buffer.from(`${key}\n`.repeat(3000)),
  ]);
  tickets.push({
    key,
    title: `Phiếu ${key}`,
    data: data.toString("base64"),
    printer: { id: "quay", name: "Quầy", windows: printer, host: "", port: 9100 },
  });
  const r = await until(`${key}: trạm báo kết quả`, 60, async () => results.get(key));
  if (!r.ok) throw new Error(`${key} không in được: ${JSON.stringify(r)}`);
  await until(`${key}: giấy ra đúng từng byte`, 10, async () =>
    fs.readFileSync(paper).equals(data),
  );
}

const before = await status();
if (before.version === release.version) throw new Error("bản mới phải khác bản đang cài");
spawn(installed, ["khay"], { detached: true, stdio: "ignore" }).unref();
const paired = await fetch(`${page}/api/ghep`, {
  method: "POST",
  headers: { "X-Tram-In": "1" },
  body: JSON.stringify({ server: `http://127.0.0.1:${shop.address().port}`, code: "THU" }),
});
if (!paired.ok) throw new Error(`không ghép được: ${await paired.text()}`);
await until("nối với máy chủ", 20, async () => (await status()).state === "dang-noi-tot");
const old = processes().map((p) => p.pid);

offered = release;
await until("tự cập nhật rồi nối lại", 90, async () => {
  const s = await status();
  return s.version === release.version && s.state === "dang-noi-tot";
});
await until("biểu tượng ở khay mở lại bằng bản mới", 60, async () => {
  const now = processes();
  return now.length === 2 && now.every((p) => !old.includes(p.pid));
});
await print("sau-cap-nhat");
powershell("Restart-Service Spooler -Force");
await print("sau-khi-bo-in-khoi-dong-lai");
await until("chạy ổn thì dọn bản cũ", 120, async () => !fs.existsSync(`${installed}.cu`));

// Đo khi đã rảnh. Ngưỡng cao hơn mức đo được khoảng hai lần, để bắt lỗi rò rỉ chứ không báo động nhầm.
await sleep(30_000);
const first = processes();
await sleep(30_000);
for (const p of processes()) {
  const what = p.session === 0 ? "Dịch vụ" : "Biểu tượng khay";
  const mb = (n) => (n / 2 ** 20).toFixed(1);
  const cpu = p.cpu - first.find((x) => x.pid === p.pid).cpu;
  console.log(
    `::notice title=${what} khi rảnh::${mb(p.ws)} MB đang dùng, ${mb(p.private)} MB riêng, ${p.threads} luồng, ${p.handles} handle, ${cpu} ms CPU trong 30 giây`,
  );
  if (p.private > 8 * 2 ** 20 || p.threads > 12 || cpu > 300)
    throw new Error(`${what} dùng quá nhiều tài nguyên`);
}
process.exit();
