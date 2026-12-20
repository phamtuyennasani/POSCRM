import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/network/pos_client.dart';
import 'package:phuc_vu/core/session.dart';
import 'package:phuc_vu/features/attendance/clock_repository.dart';

import 'support.dart';

class _Device extends ClockDevice {
  String? capture;
  final messages = <String>[];
  @override
  Future<String> publicKey() async => 'public';
  @override
  Future<String> sign(String message) async {
    messages.add(message);
    return 'signature';
  }

  @override
  Future<String?> photo() async => capture;
}

void main() {
  const code = 'cn1.60123883.abcdefgh1234567890abcdeFGHIJKLMNOPQRSTUVWXYZ';
  const scanUrl = 'http://pos.local/cham-ca#$code';
  test('QR chỉ dùng mã của chi nhánh đăng nhập, bỏ qua địa chỉ đích', () {
    expect(readClockCode(scanUrl, 'cn1'), code);
    expect(() => readClockCode(scanUrl, 'cn2'), throwsA(isA<PosError>()));
    expect(
      () => readClockCode('http://pos.local/khac#$code', 'cn1'),
      throwsA(isA<PosError>()),
    );
  });
  test('Chuẩn chữ ký P-256 ghép hai số nguyên đủ 32 byte mỗi vế', () {
    final der = Uint8List.fromList([
      0x30,
      38,
      2,
      33,
      0,
      128,
      ...List.filled(31, 0),
      2,
      1,
      17,
    ]);
    final bytes = toP1363(der);
    expect(bytes, [128, ...List.filled(62, 0), 17]);
    expect(base64Encode(bytes).length, 88);
    expect(
      signingMessage(
        'pass',
        '  TuAn  ',
        id: 'shift',
        action: 'IN',
        photo: 'photo',
      ),
      '["poscrm.clock.v1","pass","tuan","shift","IN","photo"]',
    );
  });
  test('Tắt chấm công thì không gửi yêu cầu, không mở khóa thiết bị', () async {
    final device = _Device();
    final dio = fakeDio((r) => fail('Không gọi API khi đang tắt'));
    addTearDown(() => dio.close(force: true));
    await expectLater(
      ClockRepository(PosClient(dio), saved, device).scan(scanUrl),
      throwsA(isA<PosError>()),
    );
    expect(device.messages, isEmpty);
  });
  test(
    'Đúng máy chủ, chờ duyệt thiết bị, hủy camera và chấm hai mốc có ảnh',
    () async {
      final user = Session(
        saved.server,
        saved.token,
        saved.name,
        saved.expires,
        branchId: 'cn1',
        userId: 'nv1',
        username: 'tuan',
        qrAttendanceEnabled: true,
      );
      final device = _Device();
      var pending = true;
      var action = 'IN';
      final keys = <String>{};
      final dio = fakeDio((r) {
        expect(r.uri.origin, saved.server.origin);
        expect(r.uri.path, ApiPaths.clock);
        expect(r.headers['Authorization'], isNull);
        expect(keys.add(r.headers['Idempotency-Key'] as String), isTrue);
        if (r.data['op'] == 'scan') {
          expect(r.data['code'], code);
          return reply({'pass': 'pass', 'remaining': 120000});
        }
        expect(r.data['username'], 'tuan');
        expect(r.data['signature'], 'signature');
        if (pending) return reply({'pending': true, 'code': 'A001'});
        if (r.data['op'] == 'lookup') {
          return reply({
            'rows': [
              {
                'id': 'shift',
                'day': '2026-12-20',
                'name': 'Ca sáng',
                'start': 480,
                'end': 720,
                'action': action,
              },
            ],
          });
        }
        expect(r.data['op'], 'punch');
        expect(r.data['action'], action);
        expect(r.data['photo'], device.capture);
        expect(
          device.messages.last,
          signingMessage(
            'pass',
            'tuan',
            id: 'shift',
            action: action,
            photo: device.capture!,
          ),
        );
        return reply({'ok': true});
      });
      addTearDown(() => dio.close(force: true));
      final repo = ClockRepository(PosClient(dio), user, device);
      final scan = await repo.scan(scanUrl);
      expect((await repo.shifts(scan, '1234')).waiting, 'A001');
      pending = false;
      final shift = (await repo.shifts(scan, '1234')).shifts.single;
      expect(await repo.punch(scan, '1234', shift), isFalse);
      expect(keys.length, 3);
      device.capture = 'vao';
      expect(await repo.punch(scan, '1234', shift), isTrue);
      action = 'OUT';
      device.capture = 'ra';
      final second = await repo.scan(scanUrl);
      expect(
        await repo.punch(
          second,
          '1234',
          (await repo.shifts(second, '1234')).shifts.single,
        ),
        isTrue,
      );
      expect(keys.length, 7);
      expect(user.encode(), isNot(contains('1234')));
    },
  );
}
