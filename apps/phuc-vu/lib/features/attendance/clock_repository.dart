import 'dart:convert';
import 'dart:io';

import 'package:asn1lib/asn1lib.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:uuid/uuid.dart';

import '../../core/network/api_paths.dart';
import '../../core/network/json.dart';
import '../../core/network/pos_client.dart';
import '../../core/session.dart';

/// Mã QR chỉ cung cấp thử thách. Mọi yêu cầu vẫn gửi đến máy chủ đã đăng nhập.
String readClockCode(String text, String branchId) {
  final uri = Uri.tryParse(text);
  if (uri == null ||
      !{'https', 'http'}.contains(uri.scheme) ||
      uri.host.isEmpty ||
      uri.path != '/cham-ca' ||
      uri.fragment.length < 50 ||
      uri.fragment.length > 120 ||
      uri.fragment.split('.').length != 3) {
    throw const PosError('Hãy quét mã chấm công trên màn hình của quán.');
  }
  if (uri.fragment.split('.').first != branchId) {
    throw const PosError('Mã QR của chi nhánh khác.');
  }
  return uri.fragment;
}

String signingMessage(
  String pass,
  String username, {
  String id = '',
  String action = '',
  String photo = '',
}) => jsonEncode([
  'poscrm.clock.v1',
  pass,
  username.trim().toLowerCase(),
  id,
  action,
  photo,
]);

/// Hai nền tảng trả về chữ ký DER. API chấm công sử dụng 2 số nguyên 32 byte.
Uint8List toP1363(Uint8List der) {
  final sequence = ASN1Parser(der).nextObject() as ASN1Sequence;
  if (sequence.elements.length != 2) {
    throw const FormatException('Chữ ký không hợp lệ');
  }
  final result = Uint8List(64);
  for (final (i, element) in sequence.elements.indexed) {
    final value = (element as ASN1Integer).valueAsBigInteger;
    if (value <= BigInt.zero || value.bitLength > 256) {
      throw const FormatException('Chữ ký không hợp lệ');
    }
    final hex = value.toRadixString(16).padLeft(64, '0');
    for (var j = 0; j < 32; j++) {
      result[32 * i + j] = int.parse(
        hex.substring(2 * j, 2 * j + 2),
        radix: 16,
      );
    }
  }
  return result;
}

class ClockDevice {
  static const _channel = MethodChannel('vn.poscrm.phuc_vu/clock');
  Future<String> publicKey() async =>
      base64Encode((await _channel.invokeMethod<Uint8List>('publicKey'))!);
  Future<String> sign(String message) async => base64Encode(
    toP1363(
      (await _channel.invokeMethod<Uint8List>('sign', utf8.encode(message)))!,
    ),
  );
  Future<String?> photo() async {
    final photo = await ImagePicker().pickImage(
      source: ImageSource.camera,
      preferredCameraDevice: CameraDevice.front,
      maxHeight: 800,
      maxWidth: 800,
      imageQuality: 70,
      requestFullMetadata: false,
    );
    if (photo == null) return null;
    try {
      final bytes = await photo.readAsBytes();
      if (bytes.length > 320 * 1024 ||
          bytes.length < 32 ||
          bytes[0] != 255 ||
          bytes[1] != 216) {
        throw const PosError('Cần ảnh JPEG dưới 320 KB. Vui lòng chụp lại.');
      }
      return base64Encode(bytes);
    } finally {
      try {
        await File(photo.path).delete();
      } on FileSystemException {
        /* Ảnh tạm có thể đã được hệ điều hành thu hồi. */
      }
    }
  }
}

class ClockShift {
  ClockShift.fromJson(Json row)
    : id = row.requireText('id'),
      name = row.requireText('name'),
      day = row.requireText('day'),
      start = row.integer('start'),
      end = row.integer('end'),
      action = row.requireText('action');
  final String id, name, day, action;
  final int start, end;
  String get label => switch (action) {
    'IN' => 'Vào ca',
    'OUT' => 'Ra ca',
    _ => 'Đã xong',
  };
}

typedef ClockScan = ({String pass, String publicKey, DateTime expires});
typedef ShiftList = ({String? waiting, List<ClockShift> shifts});

class ClockRepository {
  ClockRepository(this.client, this.session, this.device);
  final PosClient client;
  final Session session;
  final ClockDevice device;

  Future<Json> _post(Json data) => client.request(
    ApiPaths.clock,
    server: session.server,
    key: const Uuid().v4(),
    body: data,
    method: 'POST',
  );
  Future<ClockScan> scan(String raw) async {
    if (!session.qrAttendanceEnabled || session.username.isEmpty) {
      throw const PosError('Chấm công QR chưa được bật.');
    }
    final code = readClockCode(raw, session.branchId);
    final publicKey = await device.publicKey();
    final started = DateTime.now();
    final result = await _post({
      'op': 'scan',
      'code': code,
      'publicKey': publicKey,
    });
    return (
      pass: result.requireText('pass'),
      publicKey: publicKey,
      expires: started.add(Duration(milliseconds: result.integer('remaining'))),
    );
  }

  Future<Json> _signed(
    ClockScan scan,
    String pin, {
    ClockShift? shift,
    String photo = '',
  }) async {
    if (!session.qrAttendanceEnabled ||
        !DateTime.now().isBefore(scan.expires)) {
      throw const PosError('Phiên chấm công đã hết hạn. Vui lòng quét lại.');
    }
    final signature = await device.sign(
      signingMessage(
        scan.pass,
        session.username,
        id: shift?.id ?? '',
        action: shift?.action ?? '',
        photo: photo,
      ),
    );
    return _post({
      'op': shift == null ? 'lookup' : 'punch',
      'pass': scan.pass,
      'publicKey': scan.publicKey,
      'username': session.username,
      'pin': pin,
      'signature': signature,
      if (shift != null) ...{
        'id': shift.id,
        'action': shift.action,
        'photo': photo,
      },
    });
  }

  Future<ShiftList> shifts(ClockScan scan, String pin) async {
    final data = await _signed(scan, pin);
    if (data['pending'] == true) {
      return (waiting: data.requireText('code'), shifts: <ClockShift>[]);
    }
    return (
      waiting: null,
      shifts: data
          .rows('rows', required: true)
          .map(ClockShift.fromJson)
          .toList(),
    );
  }

  Future<bool> punch(ClockScan scan, String pin, ClockShift shift) async {
    if (!{'IN', 'OUT'}.contains(shift.action)) {
      throw const PosError('Ca này đã kết thúc.');
    }
    final photo = await device.photo();
    if (photo == null) return false;
    await _signed(scan, pin, shift: shift, photo: photo);
    return true;
  }
}
