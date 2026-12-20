import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import 'auth_controller.dart';

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key, required this.state});
  final AuthState state;
  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final user = TextEditingController();
  final secret = TextEditingController();
  late final server = TextEditingController(text: widget.state.server);
  bool hide = true;
  bool checking = false;
  String? connection;
  bool ready = false;

  @override
  void dispose() {
    user.dispose();
    secret.dispose();
    server.dispose();
    super.dispose();
  }

  Future<void> _test() async {
    setState(() {
      checking = true;
      connection = null;
    });
    try {
      await ref.read(authRepositoryProvider).checkServer(server.text);
      ready = true;
      connection = 'Đã kết nối PosCRM';
    } catch (e) {
      ready = false;
      connection = userMessage(e);
    } finally {
      if (mounted) setState(() => checking = false);
    }
  }

  Future<void> _login() async {
    if (widget.state.busy || checking) return;
    FocusScope.of(context).unfocus();
    final value = secret.text;
    secret.clear();
    setState(() => hide = true);
    await ref.read(authProvider.notifier).login(server.text, user.text, value);
  }

  @override
  Widget build(BuildContext context) {
    final busy = widget.state.busy || checking;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 22),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 430),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Row(
                    children: [
                      DecoratedBox(
                        decoration: BoxDecoration(
                          color: pine,
                          borderRadius: BorderRadius.all(Radius.circular(13)),
                        ),
                        child: Padding(
                          padding: EdgeInsets.all(11),
                          child: Icon(
                            Icons.diamond_rounded,
                            color: Color(0xFFE4BB70),
                            size: 24,
                          ),
                        ),
                      ),
                      SizedBox(width: 12),
                      Text(
                        'PosCRM',
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 24,
                          color: pine,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 34),
                  const Text(
                    'Đăng nhập Phục vụ',
                    style: TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -.5,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Chi nhánh được chọn theo tài khoản của bạn.',
                    style: TextStyle(color: quiet),
                  ),
                  const SizedBox(height: 24),
                  TextField(
                    controller: user,
                    enabled: !busy,
                    textInputAction: TextInputAction.next,
                    autocorrect: false,
                    decoration: const InputDecoration(
                      labelText: 'Tên đăng nhập',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: secret,
                    enabled: !busy,
                    obscureText: hide,
                    autocorrect: false,
                    enableSuggestions: false,
                    onSubmitted: (_) => _login(),
                    decoration: InputDecoration(
                      labelText: 'Mã PIN hoặc mật khẩu',
                      prefixIcon: const Icon(Icons.lock_outline),
                      suffixIcon: IconButton(
                        tooltip: hide ? 'Hiện mật khẩu' : 'Ẩn mật khẩu',
                        onPressed: () => setState(() => hide = !hide),
                        icon: Icon(
                          hide
                              ? Icons.visibility_outlined
                              : Icons.visibility_off_outlined,
                        ),
                      ),
                    ),
                  ),
                  if (widget.state.message case final message?)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(
                        message,
                        style: const TextStyle(color: danger),
                      ),
                    ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: busy ? null : _login,
                    child: Text(
                      widget.state.busy ? 'Đang xử lý…' : 'Đăng nhập',
                    ),
                  ),
                  if (widget.state.retry)
                    TextButton(
                      onPressed: () => ref.invalidate(authProvider),
                      child: const Text('Thử khôi phục phiên'),
                    ),
                  const SizedBox(height: 26),
                  const Divider(),
                  const SizedBox(height: 16),
                  const Text(
                    'Máy chủ tại quán',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: server,
                    enabled: !busy,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    onChanged: (_) => setState(() => connection = null),
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.dns_outlined),
                      hintText: '192.168.1.10:3000',
                    ),
                  ),
                  if (connection != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        connection!,
                        style: TextStyle(color: ready ? jade : danger),
                      ),
                    ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: busy ? null : _test,
                      icon: const Icon(Icons.wifi_tethering, size: 19),
                      label: Text(
                        checking ? 'Đang kiểm tra…' : 'Kiểm tra kết nối',
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
