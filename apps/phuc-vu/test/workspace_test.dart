import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/features/dining/floor_view.dart';

import 'support.dart';

void main() {
  testWidgets(
    'Thu hồi phiên lúc chọn món: đăng nhập lại đúng người sẽ lấy lại nháp',
    (tester) async {
      var revoked = false;
      await startApp(tester, (r) {
        if (r.uri.path == ApiPaths.login) {
          return reply({...profile(), 'token': 'app.new'});
        }
        if (r.uri.path == ApiPaths.order('o1')) {
          return revoked ? reply({}, 401) : reply(ticketData());
        }
        return standard(r);
      });
      await tap(tester, find.byKey(const ValueKey('table-t1')));
      await tap(tester, find.text('Gọi món'));
      await tap(tester, find.text('Cà phê sữa'));
      expect(find.text('Xem nháp'), findsOneWidget);
      revoked = true;
      await tap(tester, find.byTooltip('Tải lại thực đơn'));
      expect(find.text('Đăng nhập Phục vụ'), findsOneWidget);
      expect(find.text('Cà phê sữa'), findsNothing);
      revoked = false;
      await tester.enterText(find.byType(TextField).first, 'tuan');
      await tester.enterText(find.byType(TextField).at(1), '1234');
      await tap(tester, find.text('Đăng nhập'));
      await tap(tester, find.byKey(const ValueKey('table-t1')));
      await tap(tester, find.textContaining('đang lưu trên máy'));
      expect(find.text('1 × Cà phê sữa'), findsOneWidget);
      expect(find.text('Thêm vào đơn'), findsOneWidget);
      await unmount(tester);
    },
  );
  testWidgets('Điện thoại nhỏ: chọn bàn, tìm món, xem nháp, chốt và báo bếp', (
    tester,
  ) async {
    var version = 1;
    final items = <Json>[];
    var sends = 0;
    await startApp(tester, (req) {
      if (req.uri.path == ApiPaths.order('o1')) {
        return reply(ticketData(items: items, version: version));
      }
      if (req.uri.path == ApiPaths.items('o1')) {
        expect(req.data['version'], version);
        expect(req.data['items'], [
          {'productId': 'p1', 'quantity': 1},
        ]);
        expect(req.headers['Idempotency-Key'], isNotEmpty);
        items.add({
          'id': 'line1',
          'name': 'Cà phê sữa',
          'quantity': 1,
          'amount': 12000,
          'status': 'DRAFT',
        });
        version++;
        return reply({});
      }
      if (req.uri.path == ApiPaths.send('o1')) {
        expect(req.data['version'], version);
        items.single['status'] = 'READY';
        sends++;
        version++;
        return reply({'sent': 1});
      }
      return standard(req);
    }, size: const Size(360, 720));
    await tap(tester, find.byKey(const ValueKey('table-t1')));
    expect(find.byType(FloorView), findsNothing);
    await tap(tester, find.text('Gọi món'));
    await tester.enterText(find.byType(TextField).last, 'ca phe');
    await tester.pumpAndSettle();
    await tap(tester, find.text('Cà phê sữa'));
    await tap(tester, find.text('Xem nháp'));
    expect(items, isEmpty);
    await tap(tester, find.text('Thêm vào đơn'));
    expect(find.text('Chưa gửi bếp'), findsOneWidget);
    expect(sends, 0);
    await tap(tester, find.text('Gửi bếp · 1'));
    await tap(tester, find.widgetWithText(FilledButton, 'Gửi bếp'));
    expect(sends, 1);
    expect(find.text('Chờ mang ra'), findsOneWidget);
    await tap(tester, find.byTooltip('Về phòng bàn'));
    expect(find.byType(FloorView), findsOneWidget);
    await unmount(tester);
  });

  testWidgets('Tablet: lọc bàn của tôi, hai cột, xem cọc và chọn bàn để ghép', (
    tester,
  ) async {
    await startApp(tester, (req) {
      if (req.uri.path == ApiPaths.order('o1')) {
        final row = ticketData();
        row['order']['totals'] = {'total': 145000};
        row['order']['depositInfo'] = {'pending': 50000, 'due': 95000};
        return reply(row);
      }
      return standard(req);
    }, size: const Size(1024, 768));
    await tap(tester, find.textContaining('Bàn của tôi ·'));
    expect(find.text('Bàn 2'), findsNothing);
    await tap(tester, find.byKey(const ValueKey('table-t1')));
    expect(find.byType(FloorView), findsOneWidget);
    expect(find.text('95.000đ'), findsOneWidget);
    expect(find.textContaining('Cọc 50.000đ'), findsOneWidget);
    await tap(tester, find.byTooltip('Thao tác bàn'));
    await tap(tester, find.text('Ghép bàn trống'));
    expect(find.text('Bàn 2'), findsOneWidget);
    await tap(tester, find.text('Bàn 2'));
    expect(find.text('Ghép bàn trống (1)'), findsOneWidget);
    await unmount(tester);
  });

  testWidgets('401 từ đơn đóng toàn bộ màn cũ và yêu cầu đăng nhập lại', (
    tester,
  ) async {
    await startApp(
      tester,
      (req) =>
          req.uri.path == ApiPaths.order('o1') ? reply({}, 401) : standard(req),
    );
    await tap(tester, find.byKey(const ValueKey('table-t1')));
    expect(find.text('Đăng nhập Phục vụ'), findsOneWidget);
    expect(find.byType(FloorView), findsNothing);
    await unmount(tester);
  });
}
