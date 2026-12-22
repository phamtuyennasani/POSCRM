import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/features/menu/options_sheet.dart';

import 'support.dart';

Json designFloor() => {
  'areas': [
    {'id': 'a', 'name': 'Tầng 1'},
    {'id': 'b', 'name': 'Sân vườn'},
    {'id': 'c', 'name': 'VIP'},
  ],
  'tables': [
    for (var i = 1; i <= 18; i++)
      {
        'id': 't$i',
        'name': i <= 10
            ? 'B$i'
            : i <= 15
            ? 'S${i - 10}'
            : 'V${i - 15}',
        'areaId': i <= 10
            ? 'a'
            : i <= 15
            ? 'b'
            : 'c',
        'seats': 4,
        'orderIds': [
          if ([1, 3, 4, 6, 7, 9, 10, 12, 13, 16].contains(i)) 'o$i',
        ],
        'qrPending': i == 7
            ? 2
            : i == 3
            ? 1
            : 0,
      },
  ],
  'orders': [
    for (final i in [1, 3, 4, 6, 7, 9, 10, 12, 13, 16])
      {
        'id': 'o$i',
        'code': 'ĐH-$i',
        'guestCount': i == 7 ? 2 : 4,
        'tableIds': ['t$i'],
        'mine': [4, 6, 7, 9].contains(i),
        'openedAt': DateTime.now()
            .subtract(Duration(minutes: i * 3))
            .toIso8601String(),
        'amountDue': i * 55000,
        'provisional': [4, 13].contains(i),
      },
  ],
  'bookings': [
    for (final i in [8, 17])
      {
        'tableId': 't$i',
        'startAt': DateTime.now()
            .add(const Duration(hours: 1))
            .toIso8601String(),
      },
  ],
};

Json designMenu() => {
  'categories': [
    {'id': 'lau', 'name': 'Lẩu'},
    {'id': 'sea', 'name': 'Hải sản'},
    {'id': 'main', 'name': 'Món chính'},
    {'id': 'drink', 'name': 'Đồ uống'},
  ],
  'products': [
    {
      'id': 'p1',
      'code': 'LT',
      'name': 'Lẩu thái hải sản',
      'categoryId': 'lau',
      'price': 180000,
      'variants': [
        {'id': 'v1', 'name': 'Nhỏ', 'price': 180000},
        {'id': 'v2', 'name': 'Vừa', 'price': 260000},
        {'id': 'v3', 'name': 'Lớn', 'price': 340000},
      ],
    },
    {
      'id': 'p2',
      'code': 'LN',
      'name': 'Lẩu nấm gà ta',
      'categoryId': 'lau',
      'price': 220000,
    },
    {
      'id': 'p3',
      'code': 'LR',
      'name': 'Lẩu riêu cua bắp bò',
      'categoryId': 'lau',
      'price': 250000,
    },
    {
      'id': 'p4',
      'code': 'CC',
      'name': 'Cá chẽm hấp xì dầu',
      'categoryId': 'sea',
      'price': 320000,
      'byWeight': true,
      'unit': 'kg',
    },
    {
      'id': 'p5',
      'code': 'TS',
      'name': 'Tôm sú nướng muối ớt',
      'categoryId': 'sea',
      'price': 650000,
      'byWeight': true,
      'unit': 'kg',
    },
    {
      'id': 'p6',
      'code': 'GH',
      'name': 'Ghẹ hấp bia',
      'categoryId': 'sea',
      'price': 480000,
      'byWeight': true,
      'unit': 'kg',
      'soldOut': true,
    },
    {
      'id': 'p7',
      'code': 'RM',
      'name': 'Rau muống xào tỏi',
      'categoryId': 'main',
      'price': 65000,
    },
    {
      'id': 'p8',
      'code': 'BL',
      'name': 'Bò lúc lắc khoai tây',
      'categoryId': 'main',
      'price': 185000,
    },
    {
      'id': 'p9',
      'code': 'CC',
      'name': 'Cơm chiên hải sản',
      'categoryId': 'main',
      'price': 95000,
    },
  ],
};

Json designTicket() {
  final data = ticketData(
    items: [
      {
        'id': 'l1',
        'name': 'Bia Tiger lon',
        'quantity': 2,
        'amount': 50000,
        'status': 'DRAFT',
      },
      {
        'id': 'l2',
        'name': 'Cá chẽm hấp xì dầu',
        'quantity': 1.2,
        'unit': 'kg',
        'byWeight': true,
        'pendingWeight': true,
        'amount': 384000,
        'status': 'SENT',
        'sentAt': '2026-12-21T04:30:00Z',
      },
      {
        'id': 'l3',
        'name': 'Combo Trưa Sen',
        'quantity': 1,
        'subtitle': 'Gỏi cuốn tôm thịt · Cơm chiên hải sản · Trà tắc',
        'amount': 159000,
        'status': 'PREPARING',
        'sentAt': '2026-12-21T04:30:00Z',
      },
      {
        'id': 'l4',
        'name': 'Trà tắc',
        'quantity': 2,
        'note': 'Ít đá',
        'amount': 50000,
        'status': 'READY',
        'sentAt': '2026-12-21T04:30:00Z',
      },
    ],
  );
  data['order'].addAll({
    'id': 'o7',
    'staff': 'Tuấn',
    'note': 'Khách dị ứng đậu phộng',
    'totals': {'total': 394000},
    'tables': [
      {'id': 't7', 'name': 'Bàn 7'},
    ],
  });
  return data;
}

Handler designHandler = (r) {
  if (r.uri.path == ApiPaths.floor) return reply(designFloor());
  if (r.uri.path == ApiPaths.catalog) return reply(designMenu());
  if (r.uri.path == ApiPaths.order('o7')) return reply(designTicket());
  if (r.uri.path == ApiPaths.guestDesk) {
    return reply({
      'rows': [
        {
          'id': 'qr7',
          'orderId': 'o7',
          'tableName': 'Bàn 7',
          'kind': 'ORDER',
          'created': '2026-12-21T04:44:00Z',
          'lines': [
            {
              'name': 'Nước cam ép',
              'quantity': 1,
              'price': 45000,
              'note': 'Không đường',
            },
            {'name': 'Chè khúc bạch', 'quantity': 1, 'price': 45000},
          ],
        },
      ],
    });
  }
  if (r.uri.path == ApiPaths.notices) {
    return reply({
      'notices': [
        {
          'id': 'n1',
          'title': 'Bàn 7 · Trà tắc',
          'body': '2 ly đã xong, mang ra cho khách',
          'kind': 'READY',
          'status': 'waiting',
          'orderOpen': true,
          'orderId': 'o7',
        },
        {
          'id': 'n2',
          'title': 'Bàn 4 · Ghẹ hấp bia',
          'body': 'Bếp báo hết món. Hỏi khách chọn món thay thế.',
          'kind': 'SOLD_OUT',
          'status': 'soldout',
        },
      ],
    });
  }
  return standard(r);
};

Future<void> capture(WidgetTester tester, String name) async {
  expect(tester.takeException(), isNull);
  if (Platform.environment['POS_DESIGN_CAPTURE'] != '1') return;
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(const ValueKey('app-canvas')),
  );
  await tester.runAsync(() async {
    final image = await boundary.toImage();
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    final file = File('build/design-review/$name.png');
    await file.parent.create(recursive: true);
    await file.writeAsBytes(data!.buffer.asUint8List());
  });
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    final loader = FontLoader('Be Vietnam Pro');
    for (final name in ['Regular']) {
      loader.addFont(rootBundle.load('assets/fonts/$name.ttf'));
    }
    await loader.load();
    final icons = FontLoader('MaterialIcons')
      ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
    await icons.load();
  });

  testWidgets('Điện thoại: ba cột bàn, điều hướng và chọn cỡ món', (
    tester,
  ) async {
    await startApp(tester, designHandler);
    final first = tester.getTopLeft(find.byKey(const ValueKey('table-t1')));
    final third = tester.getTopLeft(find.byKey(const ValueKey('table-t3')));
    expect(third.dy, first.dy);
    expect(third.dx, greaterThan(first.dx));
    await capture(tester, 'phone-tables');
    await tap(tester, find.byKey(const ValueKey('nav-1')));
    await capture(tester, 'phone-notices');
    await tap(tester, find.text('Ra bàn xác nhận'));
    await capture(tester, 'phone-qr-review');
    await tap(tester, find.byTooltip('Đóng'));
    await tap(tester, find.byKey(const ValueKey('nav-2')));
    expect(find.text('Tuấn'), findsOneWidget);
    await capture(tester, 'phone-account');
    await tap(tester, find.byType(Switch));
    expect(tester.widget<Switch>(find.byType(Switch)).value, isFalse);
    await tap(tester, find.byKey(const ValueKey('nav-0')));
    await tap(tester, find.byKey(const ValueKey('table-t7')));
    await capture(tester, 'phone-ticket');
    await tap(tester, find.text('Gọi món'));
    await capture(tester, 'phone-menu');
    await tap(tester, find.text('Lẩu thái hải sản'));
    await tap(tester, find.text('Vừa'));
    await capture(tester, 'phone-options');
    await tap(tester, find.textContaining('Thêm món ·'));
    await tap(tester, find.text('Xem nháp'));
    expect(find.text('1 × Lẩu thái hải sản · Vừa'), findsOneWidget);
    await unmount(tester);
  });

  testWidgets('Mở bàn với số khách và ghi chú rồi chuyển sang gọi món', (
    tester,
  ) async {
    Json? opened;
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.orders) {
        opened = object(r.data);
        expect(r.headers['Idempotency-Key'], isNotEmpty);
        return reply({'id': 'o2'});
      }
      if (r.uri.path == ApiPaths.order('o2')) {
        final result = ticketData();
        result['order']['id'] = 'o2';
        result['order']['tables'] = [
          {'id': 't2', 'name': 'B2'},
        ];
        return reply(result);
      }
      return designHandler(r);
    });
    await tap(tester, find.byKey(const ValueKey('table-t2')));
    await capture(tester, 'phone-open-table');
    await tap(tester, find.text('6'));
    await tap(tester, find.text('Thêm ghi chú'));
    await tester.enterText(find.byType(TextField), 'Ghế cho bé');
    await tap(tester, find.text('Mở bàn và gọi món'));
    expect(opened, {
      'type': 'DINE_IN',
      'tableIds': ['t2'],
      'guestCount': 6,
      'note': 'Ghế cho bé',
    });
    expect(find.text('B2 · Gọi món'), findsOneWidget);
    await unmount(tester);
  });

  testWidgets('Tách lẻ món thường, tách nguyên combo và món cân', (
    tester,
  ) async {
    Json? split;
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.split('o7')) {
        split = object(r.data);
        return reply({'targetOrderId': 'o8'});
      }
      if (r.uri.path == ApiPaths.order('o8')) return reply(ticketData());
      if (r.uri.path == ApiPaths.order('o7')) {
        final result = designTicket();
        final items = result['order']['items'] as List;
        items[1]['pendingWeight'] = false;
        items[2]['quantity'] = 2;
        items[2]['children'] = [
          {
            'id': 'child',
            'name': 'Gỏi cuốn',
            'status': 'PREPARING',
            'quantity': 2,
          },
        ];
        return reply(result);
      }
      return designHandler(r);
    });
    await tap(tester, find.byKey(const ValueKey('table-t7')));
    await tap(tester, find.byTooltip('Thao tác bàn'));
    await tap(tester, find.text('Tách đơn'));
    await capture(tester, 'phone-split');
    final line = find
        .ancestor(of: find.text('Trà tắc'), matching: find.byType(Row))
        .first;
    await tap(
      tester,
      find.descendant(of: line, matching: find.byTooltip('Tăng')),
    );
    for (final name in ['Combo Trưa Sen', 'Cá chẽm hấp xì dầu']) {
      final row = find
          .ancestor(of: find.text(name), matching: find.byType(Row))
          .first;
      await tap(
        tester,
        find.descendant(of: row, matching: find.byTooltip('Tăng')),
      );
      expect(
        tester
            .widget<IconButton>(
              find.descendant(
                of: row,
                matching: find.byWidgetPredicate(
                  (w) => w is IconButton && w.tooltip == 'Tăng',
                ),
              ),
            )
            .onPressed,
        isNull,
      );
    }
    await tap(tester, find.text('B2'));
    await tap(tester, find.text('Tách đơn (3)'));
    await tap(tester, find.widgetWithText(FilledButton, 'Xác nhận'));
    expect(split, {
      'version': 1,
      'lines': [
        {'itemId': 'l2', 'quantity': 1.2},
        {'itemId': 'l3', 'quantity': 2},
        {'itemId': 'l4', 'quantity': 1},
      ],
      'target': {'kind': 'table', 'tableId': 't2'},
      'notifyKitchen': true,
    });
    await unmount(tester);
  });

  testWidgets('Bàn đặt trước mở thông tin khách và món đã đặt', (tester) async {
    await startApp(tester, (r) {
      if (r.uri.path == ApiPaths.reservations) {
        return reply({
          'bookings': [
            {
              'id': 'b8',
              'tableId': 't8',
              'table': 'B8',
              'customer': 'Anh Hùng',
              'guests': 6,
              'deposit': 500000,
              'note': 'Sinh nhật vợ, mang bánh ra lúc 20:00',
              'startAt': '2026-12-21T12:00:00Z',
              'endAt': '2026-12-21T14:00:00Z',
              'items': [
                {'name': 'Lẩu nấm gà ta', 'quantity': 1},
                {'name': 'Bò lúc lắc khoai tây', 'quantity': 1},
              ],
            },
          ],
        });
      }
      return designHandler(r);
    });
    await tap(tester, find.byKey(const ValueKey('table-t8')));
    expect(find.text('Anh Hùng'), findsOneWidget);
    expect(find.text('Đã cọc 500.000đ'), findsOneWidget);
    await capture(tester, 'phone-reservation');
    await tap(tester, find.byTooltip('Đóng'));
    await unmount(tester);
  });

  testWidgets('Tablet: giữ đơn bên phải và mở tùy chọn trong hộp thoại', (
    tester,
  ) async {
    await startApp(tester, designHandler, size: const Size(1180, 820));
    await capture(tester, 'tablet-tables');
    await tap(tester, find.byKey(const ValueKey('table-t7')));
    await tap(tester, find.text('Gọi món'));
    expect(
      tester.getCenter(find.text('Lẩu thái hải sản')).dx,
      lessThan(tester.getCenter(find.text('2 × Bia Tiger lon')).dx),
    );
    await capture(tester, 'tablet-menu');
    await tap(tester, find.text('Lẩu thái hải sản'));
    expect(find.byType(Dialog), findsOneWidget);
    await capture(tester, 'tablet-options');
    await tap(tester, find.byTooltip('Đóng'));
    await tap(tester, find.byTooltip('Thao tác bàn'));
    await tap(tester, find.text('Chuyển bàn'));
    await capture(tester, 'tablet-move');
    await tap(tester, find.byTooltip('Đóng'));
    await unmount(tester);
  });

  testWidgets(
    'PIN: dùng danh sách phục vụ từ máy chủ và gửi đúng người đã chọn',
    (tester) async {
      String? chosen;
      await startApp(tester, (r) {
        if (r.uri.path == ApiPaths.loginUsers) {
          return reply({
            'branch': {'id': 'cn1'},
            'users': [
              for (final name in ['Tuấn', 'Vy', 'Ngân'])
                {
                  'id': name,
                  'name': name,
                  'roleCode': 'WAITER',
                  'loginMethod': 'PIN',
                },
            ],
          });
        }
        if (r.uri.path == ApiPaths.login) {
          chosen = r.data['userId'];
          expect(r.data['branchId'], 'cn1');
          expect(r.data['secret'], '1234');
          expect(r.data.containsKey('username'), isFalse);
          return reply({...profile(), 'token': saved.token});
        }
        return standard(r);
      }, restore: false);
      await tap(tester, find.text('Tuấn'));
      await capture(tester, 'phone-login');
      tester.view.physicalSize = const Size(1180, 820);
      await tester.pumpAndSettle();
      await capture(tester, 'tablet-login');
      for (final digit in ['1', '2', '3', '4']) {
        await tap(tester, find.text(digit));
      }
      expect(chosen, 'Tuấn');
      expect(find.byKey(const ValueKey('nav-0')), findsOneWidget);
      await unmount(tester);
    },
  );

  testWidgets('Màn nhỏ và chữ lớn: đọc đơn, chọn cỡ và quay về bàn', (
    tester,
  ) async {
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await startApp(tester, designHandler, size: const Size(320, 640));
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('table-t7')),
      160,
      scrollable: find.descendant(
        of: find.byType(CustomScrollView),
        matching: find.byType(Scrollable),
      ),
    );
    await tap(tester, find.byKey(const ValueKey('table-t7')));
    await capture(tester, 'small-ticket');
    await tap(tester, find.text('Gọi món'));
    await tap(tester, find.text('Lẩu thái hải sản'));
    expect(find.byType(OptionsSheet), findsOneWidget);
    await capture(tester, 'small-options');
    await tap(tester, find.byTooltip('Đóng'));
    await tap(tester, find.byTooltip('Quay lại'));
    await tester.pumpAndSettle();
    await tap(tester, find.byTooltip('Về phòng bàn'));
    expect(find.byKey(const ValueKey('table-t1')), findsOneWidget);
    await unmount(tester);
  });
}
