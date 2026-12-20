import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/display.dart';
import 'core/session.dart';
import 'features/auth/auth_controller.dart';
import 'features/auth/login_page.dart';
import 'features/dining/providers.dart';
import 'features/dining/workspace.dart';

void main() => runApp(ProviderScope(retry: noRetry, child: const WaiterApp()));

// Chỉ người dùng quyết định thử lại nghiệp vụ. SSE có vòng nối lại riêng.
Duration? noRetry(int retryCount, Object error) => null;

class WaiterApp extends ConsumerWidget {
  const WaiterApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authProvider);
    final session = auth.value?.session;
    // Đổi người dùng sẽ hủy ngăn xếp điều hướng, SSE và toàn bộ dữ liệu phòng bàn cũ.
    return ProviderScope(
      key: ObjectKey(session),
      overrides: [
        if (session != null) sessionProvider.overrideWithValue(session),
      ],
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'PosCRM Phục vụ',
        locale: const Locale('vi', 'VN'),
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        supportedLocales: const [Locale('vi', 'VN')],
        theme: appTheme,
        home: session != null
            ? const Workspace(key: ValueKey(homePath))
            : auth.when(
                data: (account) => LoginPage(state: account),
                error: (error, _) => Scaffold(
                  body: RetryView(error, () => ref.invalidate(authProvider)),
                ),
                loading: () => const Scaffold(
                  body: Center(child: CircularProgressIndicator()),
                ),
              ),
      ),
    );
  }
}
