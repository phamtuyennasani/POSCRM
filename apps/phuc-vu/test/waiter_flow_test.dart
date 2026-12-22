import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/features/orders/order.dart';

import 'support.dart';

Json serviceTicket({Json? call, bool soldOut = false, String status = 'SENT'}) {
  final data = ticketData(
    items: [
      {
        'id': 'line1',
        'name': 'Trà gừng',
        'productId': 'p2',
        'quantity': 1,
        'amount': 12000,
        'status': status,
        'soldOut': soldOut,
      },
    ],
  );
  data['methods'] = ['CASH', 'BANK', 'CARD', 'APP'];
  data['order']['type'] = 'DINE_IN';
  if (call != null) data['order']['paymentRequest'] = call;
  return data;
}

void main() {
  test('Chặn yêu cầu trùng, nháp chưa chốt và phương thức giao hàng', () {
    final t = Ticket.fromResponse(serviceTicket());
    expect(t.canCall, isTrue);
    expect(t.methods, ['CASH', 'BANK', 'CARD']);
    expect(
      Ticket.fromResponse(serviceTicket(status: 'DRAFT')).canCall,
      isFalse,
    );
    final received = Ticket.fromResponse(
      serviceTicket(
        call: {'id': 'a', 'method': 'BANK', 'status': 'ACCEPTED', 'mine': true},
      ),
    );
    expect(received.canCall, isFalse);
    expect(received.call?.accepted, isTrue);
  });
  testWidgets(
    'Điện thoại nhỏ gửi phương thức và cờ hóa đơn, hủy trước khi nhận',
    (tester) async {
      Json? call;
      var sent = 0;
      await startApp(tester, (r) {
        if (r.uri.path == ApiPaths.order('o1')) {
          return reply(serviceTicket(call: call));
        }
        if (r.uri.path == ApiPaths.paymentRequests) {
          expect(r.headers['Idempotency-Key'], isNotEmpty);
          if (r.data['action'] == 'create') {
            expect(r.data, {
              'orderId': 'o1',
              'action': 'create',
              'method': 'BANK',
              'invoice': true,
              'version': 1,
            });
            call = {
              'id': 'call1',
              'method': 'BANK',
              'invoice': true,
              'status': 'PENDING',
              'mine': true,
            };
          } else {
            expect(r.data, {
              'orderId': 'o1',
              'action': 'cancel',
              'id': 'call1',
            });
            call = null;
          }
          sent++;
          return reply({});
        }
        return standard(r);
      }, size: const Size(320, 640));
      await tap(tester, find.byKey(const ValueKey('table-t1')));
      await tap(tester, find.text('Gọi thanh toán'));
      await tap(tester, find.text('Chuyển khoản'));
      await tap(tester, find.text('Khách cần hóa đơn công ty'));
      await tap(tester, find.text('Gửi cho thu ngân'));
      await tester.pump(const Duration(seconds: 4));
      await tester.pumpAndSettle();
      expect(find.text('Đang chờ thu ngân'), findsOneWidget);
      await tap(tester, find.text('Hủy yêu cầu'));
      await tap(tester, find.text('Hủy yêu cầu').last);
      expect(sent, 2);
      expect(find.text('Gọi thanh toán'), findsOneWidget);
      await unmount(tester);
    },
  );
  testWidgets('In tạm tính xong gửi thu ngân đúng phiên bản và bill mới nhất', (
    tester,
  ) async {
    var version = 1;
    final prints = <Object?>[], calls = <Object?>[];
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.order('o1')) {
        final data = serviceTicket();
        data['order']['version'] = version;
        // Máy khác gọi thêm món ngay trước lần in đầu
        if (version > 1) data['order']['totals'] = {'total': 57000};
        return reply(data);
      }
      if (r.uri.path == ApiPaths.provisional('o1')) {
        prints.add(r.data['version']);
        version++;
        return reply({'version': version, 'count': prints.length});
      }
      if (r.uri.path == ApiPaths.paymentRequests) {
        calls.add(r.data['version']);
        return reply({});
      }
      return standard(r);
    });
    await tap(tester, find.byKey(const ValueKey('table-t1')));
    await tap(tester, find.text('Gọi thanh toán'));
    await tap(tester, find.text('In tạm tính'));
    expect(find.text('57.000đ'), findsWidgets);
    await tap(tester, find.text('In tạm tính'));
    expect(prints, [1, 2]);
    await tap(tester, find.text('Gửi cho thu ngân'));
    expect(calls, [3]);
    expect(find.textContaining('Máy khác vừa sửa đơn'), findsNothing);
    await tester.pump(const Duration(seconds: 5));
    await unmount(tester);
  });
  testWidgets(
    'Tablet mở thực đơn bên trái, đơn còn bên phải và trở lại phòng bàn',
    (tester) async {
      await startApp(
        tester,
        (r) => r.uri.path == ApiPaths.order('o1')
            ? reply(serviceTicket())
            : standard(r),
        size: const Size(900, 700),
      );
      await tap(tester, find.byKey(const ValueKey('table-t1')));
      await tap(tester, find.text('Gọi món'));
      expect(
        tester.getCenter(find.text('Cà phê sữa')).dx,
        lessThan(tester.getCenter(find.text('1 × Trà gừng')).dx),
      );
      expect(find.byTooltip('Tài khoản'), findsOneWidget);
      await tap(tester, find.text('Cà phê sữa'));
      await tap(tester, find.byTooltip('Về sơ đồ bàn'));
      expect(find.textContaining('đang lưu trên máy'), findsOneWidget);
      expect(find.text('Bàn 2'), findsOneWidget);
      await unmount(tester);
    },
  );
  testWidgets('Nhận lịch có cọc và món đặt trước, không tự gửi bếp', (
    tester,
  ) async {
    var arrived = false;
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.reservations) {
        if (r.method == 'POST') {
          expect(r.data, {'id': 'b1', 'tableId': 't2', 'chooseAgain': false});
          arrived = true;
          return reply({'orderId': 'o1'});
        }
        return reply({
          'bookings': [
            if (!arrived)
              {
                'id': 'b1',
                'tableId': 't2',
                'table': 'Bàn 2',
                'customer': 'Thảo',
                'guests': 3,
                'startAt': '2026-12-21T12:00:00Z',
                'endAt': '2026-12-21T13:30:00Z',
                'deposit': 50000,
                'items': [
                  {'name': 'Trà gừng', 'quantity': 1},
                ],
              },
          ],
        });
      }
      if (r.uri.path == ApiPaths.order('o1')) {
        return reply(serviceTicket(status: 'DRAFT'));
      }
      return standard(r);
    });
    await tap(tester, find.byTooltip('Tìm và lọc bàn'));
    await tap(tester, find.text('Khách đặt bàn'));
    await tap(tester, find.text('Thảo'));
    expect(find.text('Đã cọc 50.000đ'), findsOneWidget);
    expect(find.text('1 × Trà gừng'), findsOneWidget);
    await tap(tester, find.text('Khách đã tới · nhận bàn'));
    expect(arrived, isTrue);
    expect(find.text('Gửi bếp · 1'), findsOneWidget);
    expect(find.text('Gọi thanh toán'), findsNothing);
    await unmount(tester);
  });
  testWidgets('Món hết đổi sang nháp và ghi chú cả bàn', (tester) async {
    final actions = <String>[];
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.order('o1')) {
        return reply(serviceTicket(status: 'DRAFT', soldOut: true));
      }
      if (r.uri.path == ApiPaths.waiterOrder) {
        actions.add(r.data['action']);
        if (r.data['action'] == 'note') {
          expect(r.data['note'], 'Ghế cho bé');
        } else {
          expect(r.data['item']['productId'], 'p1');
          expect(r.data['itemId'], 'line1');
        }
        return reply({});
      }
      return standard(r);
    });
    await tap(tester, find.byKey(const ValueKey('table-t1')));
    await tap(tester, find.byTooltip('Ghi chú bàn'));
    await tester.enterText(find.byType(TextFormField), 'Ghế cho bé');
    await tap(tester, find.text('Lưu ghi chú'));
    await tap(tester, find.text('Đổi món'));
    await tap(tester, find.text('Cà phê sữa'));
    await tap(tester, find.textContaining('Thêm món ·'));
    await tap(tester, find.text('Đổi món').last);
    expect(actions, ['note', 'replace']);
    await unmount(tester);
  });
  testWidgets(
    'Đọc thông báo thanh toán xóa số chưa đọc, tin mới được đếm lại',
    (tester) async {
      var id = 'reqA';
      await startApp(tester, (r) {
        if (r.uri.path == ApiPaths.notices) {
          return reply({
            'notices': [
              {
                'id': id,
                'kind': 'PAYMENT_PAID',
                'title': 'Đã thu xong',
                'status': 'info',
              },
            ],
          });
        }
        return standard(r);
      });
      bool unread() =>
          tester.widget<Badge>(find.byType(Badge).first).isLabelVisible;
      expect(unread(), isTrue);
      await tap(tester, find.byTooltip('Thông báo'));
      expect(find.text('Đã thu xong'), findsOneWidget);
      await tap(tester, find.byKey(const ValueKey('nav-0')));
      await tester.pumpAndSettle();
      expect(unread(), isFalse);
      id = 'reqB';
      await tap(tester, find.byTooltip('Tìm và lọc bàn'));
      await tap(tester, find.text('Làm mới'));
      expect(unread(), isTrue);
      await unmount(tester);
    },
  );
}
