import 'dart:async';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/features/menu/catalog.dart';
import 'package:phuc_vu/features/menu/draft.dart';
import 'package:phuc_vu/features/menu/draft_controller.dart';
import 'package:phuc_vu/features/orders/order.dart';

import 'support.dart';

void main() {
  testWidgets('Gọi món QR: từ chối từng dòng phải có lý do, đúng thứ tự', (
    tester,
  ) async {
    Json? body;
    await startApp(tester, (r) {
      if (r.uri.path != ApiPaths.guestDesk) return standard(r);
      if (r.method == 'POST') {
        body = object(r.data);
        return reply({'status': 'ACCEPTED'});
      }
      return reply({
        'rows': [
          if (body == null)
            {
              'id': 'qr1',
              'tableName': 'Bàn QR',
              'kind': 'ORDER',
              'lines': [
                {'name': 'Phở gà', 'quantity': 1, 'price': 45000},
                {'name': 'Nước cam', 'quantity': 1, 'price': 30000},
              ],
            },
        ],
      });
    }, size: const Size(375, 760));
    await tap(tester, find.byTooltip('Thông báo'));
    await tap(tester, find.text('Ra bàn xác nhận'));
    await tap(tester, find.text('Bỏ').last);
    await tap(tester, find.text('Xác nhận 1 món, báo bếp'));
    expect(body, isNull);
    expect(find.text('Nhập lý do cho từng món không nhận.'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).last, 'Khách đổi ý');
    await tap(tester, find.text('Xác nhận 1 món, báo bếp'));
    expect(body, {
      'op': 'decide',
      'id': 'qr1',
      'reasons': [null, 'Khách đổi ý'],
    });
    await unmount(tester);
  });

  testWidgets(
    'Trả món bắt buộc chọn cách xử lý kho và giới hạn theo số đã mang',
    (tester) async {
      Json? returned;
      await startApp(tester, (r) {
        if (r.uri.path == ApiPaths.order('o1')) {
          return reply(
            ticketData(
              items: [
                {
                  'id': 'l1',
                  'name': 'Nước suối',
                  'unit': 'chai',
                  'status': 'SERVED',
                  'quantity': 3,
                  'servedQty': 3,
                  'returnedQty': returned == null ? 1 : 3,
                },
              ],
            ),
          );
        }
        if (r.uri.path == ApiPaths.returnItem('o1', 'l1')) {
          returned = object(r.data);
          return reply({});
        }
        return standard(r);
      });
      await tap(tester, find.byKey(const ValueKey('table-t1')));
      await tap(tester, find.byTooltip('Trả món'));
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Xác nhận trả 1 chai'),
            )
            .onPressed,
        isNull,
      );
      await tap(tester, find.byTooltip('Tăng'));
      expect(
        tester
            .widget<IconButton>(
              find.byWidgetPredicate(
                (w) => w is IconButton && w.tooltip == 'Tăng',
              ),
            )
            .onPressed,
        isNull,
      );
      await tap(tester, find.text('Nhập lại kho'));
      await tap(tester, find.text('Xác nhận trả 2 chai'));
      expect(returned, {
        'version': 1,
        'quantity': 2,
        'reason': '',
        'restock': true,
      });
      expect(find.byTooltip('Trả món'), findsNothing);
      await unmount(tester);
    },
  );

  test(
    'Trong lúc chờ POS không cho bấm gửi hai lần hoặc thay đổi nháp',
    () async {
      FlutterSecureStorage.setMockInitialValues({});
      final release = Completer<void>();
      var calls = 0;
      final store = await draftStore((r) async {
        calls++;
        await release.future;
        return reply({});
      });
      final controller = store.read(draftProvider('o1').notifier);
      final item = PickedItem.create(
        Product.fromJson(productData(), {}),
        12000,
      );
      final ticket = Ticket.fromResponse(ticketData());
      await controller.add(item);
      final pending = controller.submit(ticket);
      await expectLater(controller.submit(ticket), throwsA(isA<PosError>()));
      await expectLater(controller.add(item), throwsA(isA<PosError>()));
      release.complete();
      await pending;
      expect(calls, 1);
    },
  );

  test('Món theo cân dùng tới ba số lẻ, chặn ghi chú vượt giới hạn', () {
    final product = Product.fromJson({...productData(), 'byWeight': true}, {});
    expect(
      () => PickedItem.create(product, 12000, quantity: 0.0001),
      throwsA(isA<PosError>()),
    );
    expect(PickedItem.create(product, 12000, quantity: 0.105).quantity, 0.105);
    expect(
      () => PickedItem.create(product, 12000, note: 'a' * 256),
      throwsA(isA<PosError>()),
    );
  });
}
