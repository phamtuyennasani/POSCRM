import 'dart:convert';
import 'dart:io';

import 'network/json.dart';

const homePath = '/phuc-vu';
const defaultServer = String.fromEnvironment(
  'POS_URL',
  defaultValue: 'http://10.0.2.2:3000',
);

Uri serverAddress(String input) {
  final address = input.trim();
  final uri = Uri.tryParse(
    address.contains('://') ? address : 'http://$address',
  );
  if (uri == null ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment ||
      (uri.path.isNotEmpty && uri.path != '/') ||
      uri.port < 1 ||
      uri.port > 65535) {
    throw const PosError('Nhập địa chỉ máy chủ của quán kèm cổng.');
  }
  final ip = InternetAddress.tryParse(uri.host);
  final local =
      uri.host == 'localhost' ||
      uri.host.endsWith('.local') ||
      (ip != null &&
          (ip.isLoopback ||
              ip.isLinkLocal ||
              (ip.type == InternetAddressType.IPv4 &&
                  (ip.rawAddress[0] == 10 ||
                      (ip.rawAddress[0] == 192 && ip.rawAddress[1] == 168) ||
                      (ip.rawAddress[0] == 172 &&
                          ip.rawAddress[1] >= 16 &&
                          ip.rawAddress[1] <= 31)))));
  if (uri.scheme != 'https' && !(uri.scheme == 'http' && local)) {
    throw const PosError(
      'Chỉ dùng HTTP với máy chủ trong mạng nội bộ. Địa chỉ khác cần HTTPS.',
    );
  }
  return Uri.parse(uri.origin);
}

class Session {
  final Uri server;
  final String token;
  final String name;
  final DateTime expires;
  final String? branchName;
  final String userId;
  final String branchId, username;
  final bool qrAttendanceEnabled;
  const Session(
    this.server,
    this.token,
    this.name,
    this.expires, {
    this.branchName,
    this.userId = '',
    this.branchId = '',
    this.username = '',
    this.qrAttendanceEnabled = false,
  });

  String encode() => jsonEncode({
    'server': server.origin,
    'token': token,
    'expires': expires.toIso8601String(),
  });
  factory Session.restore(String data) {
    final saved = object(jsonDecode(data));
    return Session(
      serverAddress(saved['server']),
      saved.requireText('token'),
      '',
      DateTime.parse(saved['expires']),
    );
  }
}
