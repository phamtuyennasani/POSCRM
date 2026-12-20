import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/session.dart';
import 'package:phuc_vu/features/menu/catalog.dart';
import 'package:phuc_vu/features/menu/draft.dart';
import 'package:phuc_vu/features/menu/draft_controller.dart';
import 'package:phuc_vu/features/orders/order.dart';

import 'support.dart';

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  final item = PickedItem.create(Product.fromJson(productData(), {}), 12000);
  final ticket = Ticket.fromResponse(ticketData());
  test('Tìm không dấu, giá theo cỡ, nhóm bắt buộc và combo', () {
    final menu = MenuCatalog.fromJson({
      'products': [
        {
          ...productData(),
          'variants': [
            {'id': 'v', 'name': 'Lớn', 'price': 18000},
          ],
          'modifierGroupIds': ['g'],
          'combo': {
            'groups': [
              {
                'id': 'g2',
                'name': 'Ăn kèm',
                'minSelect': 1,
                'maxSelect': 1,
                'items': [
                  {'productId': 'p2', 'name': 'Bánh', 'extraPrice': 1000},
                ],
              },
            ],
          },
        },
      ],
      'modifierGroups': [
        {
          'id': 'g',
          'name': 'Topping',
          'minSelect': 1,
          'maxSelect': 2,
          'allowQuantity': true,
          'modifiers': [
            {'id': 'm', 'name': 'Thạch', 'price': 2000},
          ],
        },
      ],
      'priceLists': [
        {
          'id': 'happy',
          'prices': {'v': 15000},
        },
      ],
    });
    expect(
      menu.search('sua ca', 'coffee').single,
      menu.search('m01', null).single,
    );
    final p = menu.products.single;
    final price = menu.priceOf(p, 'happy', p.variants.first);
    expect(price, 15000);
    expect(() => PickedItem.create(p, price), throwsA(isA<PosError>()));
    expect(
      () => PickedItem.create(p, price, variant: p.variants.first),
      throwsA(isA<PosError>()),
    );
    final picked = PickedItem.create(
      p,
      price,
      variant: p.variants.first,
      picked: {p.groups[0].choices.single: 2, p.groups[1].choices.single: 1},
      quantity: 2,
    );
    expect(picked.total, 40000);
    expect(picked.payload['modifiers'], [
      {'modifierId': 'm', 'quantity': 2},
    ]);
    expect(picked.payload['comboSelections'][0]['items'][0]['productId'], 'p2');
  });
  test('Chặn món hết, sai số lượng và cho phép món theo cân', () {
    for (final change in <Json>[
      {},
      {'soldOut': true},
      {'kind': 'TIMED'},
    ]) {
      expect(
        () => PickedItem.create(
          Product.fromJson({...productData(), ...change}, {}),
          12000,
          quantity: change.isEmpty ? 0.5 : 1,
        ),
        throwsA(isA<PosError>()),
      );
    }
    expect(
      PickedItem.create(
        Product.fromJson({...productData(), 'byWeight': true}, {}),
        12000,
        quantity: 1.25,
      ).total,
      15000,
    );
  });
  test('Hiển thị số còn thu từ máy chủ và trạng thái đã mang từng phần', () {
    final row = object(ticketData()['order']);
    final t = Ticket.fromResponse({
      'order': {
        ...row,
        'totals': {'total': 500000, 'paidTotal': 100000},
        'depositInfo': {'pending': 150000, 'due': 250000},
      },
    });
    expect(t.amountDue, 250000);
    final line = OrderLine.fromJson({
      'id': 'l',
      'name': 'Gỏi',
      'status': 'READY',
      'quantity': 3,
      'servedQty': 1,
    });
    expect(line.canServe, isTrue);
    expect(line.remaining, 2);
  });
  test('Mất phản hồi rồi mở lại app dùng đúng khóa và phiên bản trước, không ghi trùng', () async {
    final requests = <String>[], keys = <String>[];
    ResponseBody handler(RequestOptions request) {
      requests.add(jsonEncode(request.data));
      keys.add(request.headers['Idempotency-Key'] as String);
      if (requests.length == 1) {
        throw DioException.connectionError(
          requestOptions: request,
          reason: 'Wi-Fi',
        );
      }
      return reply({});
    }

    final c = await draftStore(handler);
    final controller = c.read(draftProvider('o1').notifier);
    await Future.wait([controller.add(item), controller.add(item)]);
    await expectLater(
      controller.submit(ticket),
      throwsA(isA<PosError>().having((e) => e.offline, 'offline', true)),
    );
    expect(c.read(draftProvider('o1')).requireValue.pending, isTrue);
    await expectLater(controller.add(item), throwsA(isA<PosError>()));
    final next = await draftStore(handler);
    expect(next.read(draftProvider('o1')).requireValue.items.length, 2);
    await next
        .read(draftProvider('o1').notifier)
        .submit(Ticket.fromResponse(ticketData(version: 8)));
    expect(keys, hasLength(2));
    expect(keys.first, keys.last);
    expect(requests.first, requests.last);
    expect(next.read(draftProvider('o1')).requireValue.items, isEmpty);
  });
  test('Xung đột phiên bản giữ các món nháp để xem lại', () async {
    final c = await draftStore(
      (r) => reply({
        'error': {'code': 'VERSION_CONFLICT', 'message': 'Đã thay đổi'},
      }, 409),
    );
    final controller = c.read(draftProvider('o1').notifier);
    await controller.add(item);
    await expectLater(
      controller.submit(ticket),
      throwsA(isA<PosError>().having((e) => e.conflict, 'conflict', true)),
    );
    final draft = c.read(draftProvider('o1')).requireValue;
    expect(draft.pending, isFalse);
    expect(draft.total, 12000);
    await controller.remove(item);
    expect(c.read(draftProvider('o1')).requireValue.items, isEmpty);
  });
  test('Tách nháp theo tài khoản, chi nhánh, máy chủ và đơn', () async {
    final c = await draftStore(standard);
    await c.read(draftProvider('o1').notifier).add(item);
    for (final session in [
      Session(
        saved.server,
        'app.2',
        '',
        expiry,
        userId: 'nv2',
        branchId: 'cn1',
      ),
      Session(
        saved.server,
        'app.3',
        '',
        expiry,
        userId: 'nv1',
        branchId: 'cn2',
      ),
      Session(
        serverAddress('192.168.1.50:3010'),
        'app.4',
        '',
        expiry,
        userId: 'nv1',
        branchId: 'cn1',
      ),
    ]) {
      final other = await draftStore(standard, session: session);
      expect(other.read(draftProvider('o1')).requireValue.items, isEmpty);
    }
    expect((await c.read(draftProvider('o2').future)).items, isEmpty);
    expect(
      (await draftStore(standard)).read(draftProvider('o1')).requireValue.items,
      hasLength(1),
    );
  });
}
