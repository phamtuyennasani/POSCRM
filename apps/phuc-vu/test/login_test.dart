import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/network/pos_client.dart';
import 'package:phuc_vu/core/session.dart';
import 'package:phuc_vu/features/auth/auth_repository.dart';

import 'support.dart';

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  test('Chỉ cho phép máy chủ nội bộ khi dùng HTTP', () {
    expect(
      serverAddress('192.168.1.10:3000').origin,
      'http://192.168.1.10:3000',
    );
    expect(serverAddress('https://quan.example/').scheme, 'https');
    for (final raw in [
      'http://example.org',
      'http://127.0.0.1@other.example',
      'file:///etc',
      'http://localhost/api',
      'http://172.80.5.1',
      'http://localhost:0',
      'https://localhost?token=1',
    ]) {
      expect(() => serverAddress(raw), throwsA(isA<PosError>()));
    }
  });
  testWidgets('PIN, xác định chi nhánh theo phiên, lọc khu và đăng xuất', (
    tester,
  ) async {
    var revoked = false;
    await startApp(tester, (request) {
      expect(request.headers['X-Client'], 'app');
      if (request.uri.path == ApiPaths.login) {
        expect(request.method, 'POST');
        expect(request.data['username'], 'tuan');
        expect(request.data['secret'], '1234');
        expect(request.headers.containsKey('Authorization'), isFalse);
        return reply({...profile(), 'token': saved.token});
      }
      expect(request.headers['Authorization'], 'Bearer app.test');
      if (request.uri.path == ApiPaths.logout) revoked = true;
      return standard(request);
    }, restore: false);
    await tester.enterText(find.byType(TextField).first, 'tuan');
    await tester.enterText(find.byType(TextField).at(1), '1234');
    await tap(tester, find.text('Đăng nhập'));
    expect(find.byKey(const ValueKey(homePath)), findsOneWidget);
    expect(find.text('Phục vụ · Tuấn'), findsOneWidget);
    expect(find.text('Chi nhánh Đông'), findsOneWidget);
    expect(find.text('Bàn 2'), findsOneWidget);
    await tap(tester, find.text('Sân'));
    expect(find.text('Bàn 1'), findsOneWidget);
    expect(find.text('Bàn 2'), findsNothing);
    expect(
      jsonDecode((await storage.read(key: sessionKey))!),
      jsonDecode(saved.encode()),
    );
    await tap(tester, find.byTooltip('Tài khoản'));
    expect(find.text('Chấm công QR'), findsNothing);
    await tap(tester, find.text('Đăng xuất'));
    expect(revoked, isTrue);
    expect(await storage.read(key: sessionKey), isNull);
    expect(find.text('Đăng nhập Phục vụ'), findsOneWidget);
    await unmount(tester);
  });
  for (final valid in [true, false]) {
    testWidgets(
      valid
          ? 'Khôi phục phiên rồi xem phòng bàn'
          : 'Phiên bị thu hồi phải quay lại đăng nhập',
      (tester) async {
        await startApp(tester, (request) {
          expect(request.headers['Authorization'], 'Bearer app.test');
          if (!valid) return reply({}, 401);
          return standard(request);
        });
        expect(
          find.text(valid ? 'Phòng bàn' : 'Đăng nhập Phục vụ'),
          findsOneWidget,
        );
        if (!valid) expect(await storage.read(key: sessionKey), isNull);
        await unmount(tester);
      },
    );
  }
  test('Không mở màn phục vụ với tài khoản khác vai trò', () async {
    final api = AuthRepository(
      PosClient(
        fakeDio(
          (r) => reply({
            ...profile(),
            'token': 'app.sample',
            'user': {'roleCode': 'CASHIER', 'name': 'Mai'},
          }),
        ),
      ),
      storage,
    );
    await expectLater(
      api.login(defaultServer, 'mai', 'sample'),
      throwsA(isA<PosError>()),
    );
    expect(await storage.read(key: sessionKey), isNull);
  });
  test('Hết hạn cục bộ thì xóa phiên trước khi gọi máy chủ', () async {
    final old = Session(saved.server, saved.token, '', DateTime.utc(2020));
    await storage.write(key: sessionKey, value: old.encode());
    final api = AuthRepository(
      PosClient(fakeDio((r) => fail('Không gọi máy chủ'))),
      storage,
    );
    expect(await api.restore(), isNull);
    expect(await storage.read(key: sessionKey), isNull);
  });
}
