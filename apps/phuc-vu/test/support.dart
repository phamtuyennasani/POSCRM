import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phuc_vu/core/network/api_paths.dart';
import 'package:phuc_vu/core/network/json.dart';
import 'package:phuc_vu/core/network/pos_client.dart';
import 'package:phuc_vu/core/session.dart';
import 'package:phuc_vu/features/auth/auth_controller.dart';
import 'package:phuc_vu/features/auth/auth_repository.dart';
import 'package:phuc_vu/features/dining/providers.dart';
import 'package:phuc_vu/main.dart';
import 'package:phuc_vu/features/menu/draft_controller.dart';

final expiry = DateTime.now().toUtc().add(const Duration(hours: 1));
final saved = Session(
  serverAddress(defaultServer),
  'app.test',
  'Tuấn',
  expiry,
  userId: 'nv1',
  branchId: 'cn1',
  branchName: 'Chi nhánh Đông',
);
const storage = FlutterSecureStorage();
Json profile() => {
  'user': {
    'id': saved.userId,
    'branchId': saved.branchId,
    'name': saved.name,
    'roleCode': 'WAITER',
    'branchName': saved.branchName,
  },
  'home': homePath,
  'expiresAt': expiry.toIso8601String(),
};
Json floorData() => {
  'areas': [
    {'id': 'a', 'name': 'Sân'},
    {'id': 'b', 'name': 'Lầu'},
  ],
  'tables': [
    {
      'id': 't1',
      'name': 'Bàn 1',
      'areaId': 'a',
      'seats': 4,
      'orderIds': ['o1'],
    },
    {'id': 't2', 'name': 'Bàn 2', 'areaId': 'b', 'seats': 2, 'orderIds': []},
  ],
  'orders': [
    {
      'id': 'o1',
      'code': 'ĐH-01',
      'mine': true,
      'tableIds': ['t1'],
      'guestCount': 2,
    },
  ],
};
Json ticketData({List<Json> items = const [], int version = 1}) => {
  'order': {
    'id': 'o1',
    'status': 'OPEN',
    'code': 'ĐH-01',
    'guestCount': 2,
    'version': version,
    'totals': {'total': items.length * 12000},
    'tables': [
      {'id': 't1', 'name': 'Bàn 1'},
    ],
    'items': items,
  },
};
Json productData() => {
  'id': 'p1',
  'code': 'M01',
  'name': 'Cà phê sữa',
  'unit': 'Ly',
  'price': 12000,
  'categoryId': 'coffee',
};

typedef Handler = FutureOr<ResponseBody> Function(RequestOptions);
ResponseBody reply(Json data, [int status = 200]) => ResponseBody.fromString(
  jsonEncode(data),
  status,
  headers: {
    'content-type': ['application/json; charset=utf-8'],
  },
);

class _Adapter implements HttpClientAdapter {
  _Adapter(this.handler);
  final Handler handler;
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async => handler(options);
  @override
  void close({bool force = false}) {}
}

Dio fakeDio(Handler handler) =>
    PosClient.createDio()..httpClientAdapter = _Adapter(handler);
ResponseBody standard(RequestOptions request) => switch (request.uri.path) {
  ApiPaths.me => reply(profile()),
  ApiPaths.loginUsers => reply({
    'branch': {'id': 'cn1'},
    'users': [],
  }),
  ApiPaths.floor => reply(floorData()),
  ApiPaths.guestDesk => reply({'rows': []}),
  ApiPaths.notices => reply({'notices': []}),
  ApiPaths.catalog => reply({
    'products': [productData()],
  }),
  ApiPaths.logout => reply({'ok': true}),
  _ => throw StateError('Chưa cài phản hồi ${request.uri.path}'),
};

Future<void> startApp(
  WidgetTester tester,
  Handler handler, {
  bool restore = true,
  Size size = const Size(390, 844),
}) async {
  FlutterSecureStorage.setMockInitialValues({
    if (restore) sessionKey: saved.encode(),
  });
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  final dio = fakeDio(handler);
  addTearDown(() => dio.close(force: true));
  await tester.pumpWidget(
    RepaintBoundary(
      key: const ValueKey('app-canvas'),
      child: ProviderScope(
        retry: noRetry,
        overrides: [
          dioProvider.overrideWithValue(dio),
          eventsEnabledProvider.overrideWithValue(false),
        ],
        child: const WaiterApp(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> unmount(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pump();
}

Future<ProviderContainer> draftStore(
  Handler handler, {
  Session? session,
}) async {
  final dio = fakeDio(handler);
  addTearDown(() => dio.close(force: true));
  final c = ProviderContainer.test(
    retry: noRetry,
    overrides: [
      dioProvider.overrideWithValue(dio),
      sessionProvider.overrideWithValue(session ?? saved),
    ],
  );
  c.listen(draftProvider('o1'), (_, _) {});
  await c.read(draftProvider('o1').future);
  return c;
}
