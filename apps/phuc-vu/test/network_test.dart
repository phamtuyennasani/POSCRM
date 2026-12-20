import 'package:flutter_test/flutter_test.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/network/pos_client.dart';

import 'support.dart';

void main() {
  test('Mã bàn và mã món phải được mã hóa thành từng đoạn URL', () {
    expect(ApiPaths.item('a/b', 'c?d=e'), '/api/orders/a%2Fb/items/c%3Fd%3De');
    expect(() => ApiPaths.order('..'), throwsFormatException);
  });
  test('Từ chối chuyển hướng và đường dẫn ngoài API khi mang phiên', () async {
    var calls = 0;
    final client = PosClient(
      fakeDio((req) {
        calls++;
        expect(req.followRedirects, isFalse);
        return reply({}, 302);
      }),
    );
    await expectLater(
      client.request('https://other.invalid', session: saved),
      throwsA(isA<PosError>()),
    );
    await expectLater(
      client.request(ApiPaths.floor, session: saved),
      throwsA(isA<PosError>()),
    );
    expect(calls, 1);
  });
  test('403 nghiệp vụ giữ phiên, 401 báo hết phiên', () async {
    var expired = false;
    final api = PosClient(
      fakeDio(
        (r) => reply({
          'error': {'message': 'Từ chối', 'code': 'FORBIDDEN'},
        }, r.uri.path == ApiPaths.floor ? 403 : 401),
      ),
      onExpired: (_) => expired = true,
    );
    await expectLater(
      api.request(ApiPaths.floor, session: saved),
      throwsA(isA<PosError>()),
    );
    expect(expired, isFalse);
    await expectLater(
      api.request(ApiPaths.me, session: saved),
      throwsA(isA<PosError>()),
    );
    expect(expired, isTrue);
  });
  test(
    'SSE xử lý dòng giữ kết nối, nhiều dòng, dữ liệu lỗi và thu hồi phiên',
    () async {
      final events = await parseEvents(
        Stream.fromIterable([
          ': ping',
          '',
          'event: hello',
          'data: {}',
          '',
          'event: message',
          'data: {"type":"order.updated",',
          'data: "name":"Bún bò"}',
          '',
          'data: {bad',
          '',
          'event: session-revoked',
          'data: {}',
          '',
        ]),
      ).toList();
      expect(events.map((e) => e.type), [
        'hello',
        'order.updated',
        'session-revoked',
      ]);
      expect(events[1].data['name'], 'Bún bò');
    },
  );
}
