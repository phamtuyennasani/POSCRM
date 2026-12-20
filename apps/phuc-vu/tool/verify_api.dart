// Chỉ chạy thủ công với PosCRM và MySQL thử nghiệm dùng một lần.
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/network/pos_client.dart';
import 'package:phuc_vu/core/session.dart';
import 'package:phuc_vu/features/dining/dining_repository.dart';

void check(bool ok, String label) {
  if (!ok) throw StateError(label);
  stdout.writeln('OK · $label');
}

Future<void> main() async {
  final env = Platform.environment;
  final server = serverAddress(env['POS_TEST_URL'] ?? '');
  final username = env['POS_TEST_USERNAME'];
  final pin = env['POS_TEST_PIN'];
  if (env['POS_TEST_WRITE'] != 'YES' ||
      server.host != '127.0.0.1' ||
      server.port == 3000 ||
      username == null ||
      pin == null) {
    throw StateError(
      'Cần máy chủ thử nghiệm riêng trên loopback, cổng khác 3000 và POS_TEST_WRITE=YES.',
    );
  }
  final dio = PosClient.createDio();
  final api = PosClient(dio);
  const uuid = Uuid();
  Session? active;
  try {
    final login = await api.request(
      ApiPaths.login,
      method: 'POST',
      server: server,
      body: {
        'username': username,
        'secret': pin,
        'deviceName': 'Kiểm thử Flutter',
      },
    );
    final user = object(login['user']);
    check(
      login['home'] == homePath && user['roleCode'] == 'WAITER',
      'Vai trò và màn hình ứng dụng',
    );
    final session = Session(
      server,
      login.requireText('token'),
      user.requireText('name'),
      DateTime.parse(login.requireText('expiresAt')),
      branchId: user.requireText('branchId'),
      userId: user.requireText('id'),
    );
    active = session;
    final me = await api.request(ApiPaths.me, session: session);
    check(
      object(me['user'])['branchId'] == session.branchId &&
          session.token.startsWith('app.'),
      'Phiên và chi nhánh',
    );
    final cancel = CancelToken();
    try {
      final hello = await api
          .events(session, cancel)
          .first
          .timeout(const Duration(seconds: 10));
      check(
        hello.type == 'hello' && hello.data['userId'] == session.userId,
        'Kết nối sự kiện SSE',
      );
    } finally {
      cancel.cancel();
    }
    final repo = DiningRepository(api, session);
    final requests = await repo.requests();
    final requestId = env['POS_TEST_QR_ID'];
    if (requestId != null) {
      final request = requests.singleWhere((r) => r.id == requestId);
      check(
        request.food && request.lines.length == 2 && request.orderId != null,
        'Hai dòng QR của đơn đang mở',
      );
      final before = await repo.ticket(request.orderId!);
      final responses = await Future.wait([
        for (var i = 0; i < 2; i++)
          repo.resolve(request, [null, 'Khách bỏ món này']),
      ]);
      final after = await repo.ticket(request.orderId!);
      num portions(Iterable<num> values) => values.fold(0, (a, b) => a + b);
      check(
        responses.every((s) => s == 'ACCEPTED') &&
            portions(after.lines.map((l) => l.quantity)) -
                    portions(before.lines.map((l) => l.quantity)) ==
                request.lines.first.quantity &&
            after.drafts == 0,
        'Hai máy duyệt cùng lúc chỉ nhận đúng một dòng QR',
      );
    }
    final floor = await repo.floor();
    final tables = floor.tables
        .where((t) => !t.occupied && !floor.bookings.containsKey(t.id))
        .toList();
    final menu = await repo.menu();
    final product = menu.products.firstWhere(
      (p) => p.available && p.simple && p.kind == 'NORMAL',
    );
    check(
      tables.length >= 3 && menu.search(product.code, null).contains(product),
      'Sơ đồ và thực đơn',
    );
    final openKey = uuid.v4();
    final id = await repo.open(
      tables.first.id,
      2,
      'Kiểm thử Flutter',
      key: openKey,
    );
    check(
      await repo.open(tables.first.id, 2, 'Kiểm thử Flutter', key: openKey) ==
          id,
      'Mở bàn đúng một lần',
    );
    check((await repo.floor()).orders[id]?.mine == true, 'Bàn của tôi');
    var ticket = await repo.ticket(id);
    final items = [
      {'productId': product.id, 'quantity': 2, 'note': 'Test'},
    ];
    final key = uuid.v4();
    await repo.add(id, ticket.version, items, key: key);
    await repo.add(id, ticket.version, items, key: key);
    ticket = await repo.ticket(id);
    check(
      ticket.drafts == 1 && ticket.lines.single.quantity == 2,
      'Gọi món hai lần cùng khóa chỉ thêm một lần',
    );
    await repo.edit(
      ticket,
      ticket.lines.single,
      quantity: 3,
      note: 'Không cay',
    );
    ticket = await repo.ticket(id);
    check(
      ticket.lines.single.quantity == 3 &&
          ticket.lines.single.note == 'Không cay',
      'Sửa nháp',
    );
    final sendKey = uuid.v4();
    await repo.send(ticket, key: sendKey);
    await repo.send(ticket, key: sendKey);
    ticket = await repo.ticket(id);
    check(
      ticket.drafts == 0 && ticket.lines.length == 1,
      'Gửi bếp lặp lại cùng khóa',
    );
    if (ticket.lines.single.canServe) {
      await repo.serve(ticket, ticket.lines.single, 1);
      ticket = await repo.ticket(id);
      check(ticket.lines.single.served == 1, 'Mang một phần');
    }
    await repo.move(ticket, [tables[1].id], keepCurrent: true);
    ticket = await repo.ticket(id);
    check(ticket.tables.length == 2, 'Ghép bàn trống');
    await repo.move(ticket, [tables[2].id], keepCurrent: false);
    ticket = await repo.ticket(id);
    check(ticket.tables.keys.single == tables[2].id, 'Chuyển cụm về một bàn');
    final second = await repo.split(ticket, {
      ticket.lines.first.id: 1,
    }, tableId: tables[1].id);
    ticket = await repo.ticket(id);
    check(
      ticket.lines.single.quantity == 2 &&
          (await repo.ticket(second)).lines.single.quantity == 1,
      'Tách đơn',
    );
    await repo.merge(ticket, [second]);
    ticket = await repo.ticket(id);
    check(
      ticket.lines.fold<num>(0, (sum, l) => sum + l.quantity) == 3,
      'Ghép đơn và giữ đủ số lượng',
    );
    final line = ticket.lines.firstWhere((l) => l.returnable > 0);
    await repo.returnItem(
      ticket,
      line,
      quantity: 1,
      restock: false,
      reason: 'Kiểm thử trả món',
    );
    ticket = await repo.ticket(id);
    check(
      ticket.lines.firstWhere((l) => l.id == line.id).returned == 1,
      'Ghi nhận kiểm đồ trả lại',
    );
    await repo.note(ticket, 'Kiểm thử Flutter');
    ticket = await repo.ticket(id);
    check(ticket.note == 'Kiểm thử Flutter', 'Lưu ghi chú cả bàn');
    await repo.bookings();
    check(
      (await repo.approvers()).isNotEmpty,
      'Lịch đặt và quản lý cùng chi nhánh',
    );
    check(
      ticket.canCall && ticket.methods.contains('BANK'),
      'Có phương thức chuyển khoản',
    );
    await repo.callPayment(ticket, 'BANK', true);
    ticket = await repo.ticket(id);
    check(
      ticket.call?.mine == true &&
          ticket.call?.method == 'BANK' &&
          ticket.call?.invoice == true,
      'Gọi thanh toán và yêu cầu hóa đơn',
    );
    await repo.cancelPaymentCall(ticket);
    ticket = await repo.ticket(id);
    check(ticket.call == null, 'Rút yêu cầu khi thu ngân chưa nhận');
    await repo.notices();
    await repo.printBill(ticket, key: uuid.v4());
    check(
      (await repo.floor()).orders[id]?.provisional == true,
      'Thông báo và lệnh in tạm tính',
    );
  } finally {
    try {
      if (active != null) {
        await api.request(
          ApiPaths.logout,
          session: active,
          method: 'POST',
          body: {},
        );
      }
    } finally {
      dio.close(force: true);
    }
  }
}
