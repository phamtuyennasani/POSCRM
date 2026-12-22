import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import '../../core/network/json.dart';
import 'auth_controller.dart';
import 'auth_repository.dart';

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key, required this.state});
  final AuthState state;
  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final user = TextEditingController();
  final secret = TextEditingController();
  LoginUser? account;
  bool hide = true, manual = false;
  String pin = '';
  Timer? poll;

  @override
  void didUpdateWidget(LoginPage old) {
    super.didUpdateWidget(old);
    _watchApproval();
  }

  // Trong lúc chờ, hỏi máy chủ mỗi 5 giây để máy tự mở lại ô PIN khi quản lý bấm Duyệt.
  void _watchApproval() {
    if (widget.state.deviceCode == null) {
      poll?.cancel();
      poll = null;
    } else {
      poll ??= Timer.periodic(
        const Duration(seconds: 5),
        (_) => ref.invalidate(loginDeskProvider),
      );
    }
  }

  @override
  void dispose() {
    poll?.cancel();
    user.dispose();
    secret.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (widget.state.busy) return;
    FocusScope.of(context).unfocus();
    final selected = !manual ? account : null;
    final value = selected?.pin == true ? pin : secret.text;
    secret.clear();
    setState(() {
      hide = true;
      pin = '';
    });
    await ref
        .read(authProvider.notifier)
        .login(user.text, value, account: selected);
  }

  void _digit(String digit) {
    if (widget.state.busy || account == null || pin.length >= 4) return;
    setState(() => pin += digit);
    if (pin.length == 4) _login();
  }

  @override
  Widget build(BuildContext context) {
    final busy = widget.state.busy;
    ref.listen(loginDeskProvider, (_, next) {
      if (widget.state.deviceCode != null &&
          !next.isLoading &&
          (next.value?.approved ?? false)) {
        ref.read(authProvider.notifier).leaveWaiting(approved: true);
      }
    });
    final roster = ref.watch(loginDeskProvider);
    final users = roster.value?.users ?? const <LoginUser>[];
    // Không có danh sách nhân viên thì gõ tên đăng nhập. Chi nhánh lấy theo tài khoản.
    final choosing = users.isNotEmpty && !manual;
    final selected = users.where((u) => u.id == account?.id).firstOrNull;
    final pinMode = choosing && (selected?.pin ?? true);
    const muted = Color(0xFFBFD3CA);
    Widget brand() => Row(
      children: [
        const BrandMark(),
        const SizedBox(width: 10),
        const Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'PosCRM · Phục vụ',
                style: TextStyle(
                  fontSize: 17,
                  color: Colors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                'Dành cho nhân viên phục vụ',
                style: TextStyle(fontSize: 12, color: muted),
              ),
            ],
          ),
        ),
      ],
    );
    Widget people() => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          choosing ? 'Chọn tên và nhập PIN' : 'Đăng nhập Phục vụ',
          style: const TextStyle(
            fontSize: 24,
            height: 1.3,
            fontWeight: FontWeight.w700,
            color: Colors.white,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          choosing
              ? 'Tài khoản phục vụ tại quán'
              : 'Tài khoản của bạn thuộc chi nhánh nào thì vào chi nhánh đó.',
          style: const TextStyle(fontSize: 14, color: muted),
        ),
        const SizedBox(height: 19),
        if (choosing)
          SizedBox(
            height: 92,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: users.length,
              separatorBuilder: (_, _) => const SizedBox(width: 10),
              itemBuilder: (context, index) {
                final person = users[index];
                final active = selected?.id == person.id;
                return SizedBox(
                  width: 108,
                  child: Material(
                    color: active ? Colors.transparent : Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: busy || person.locked
                          ? null
                          : () => setState(() {
                              account = person;
                              pin = '';
                              secret.clear();
                            }),
                      child: Opacity(
                        opacity: person.locked ? .5 : 1,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            CircleAvatar(
                              radius: 20,
                              backgroundColor: gold,
                              foregroundColor: pine,
                              child: person.locked
                                  ? const Icon(Icons.lock_outline, size: 18)
                                  : Text(
                                      person.name.characters.first
                                          .toUpperCase(),
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              person.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 14,
                                color: active ? Colors.white : ink,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        if (!choosing) ...[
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
        ],
        if (!pinMode) ...[
          if (choosing) const SizedBox(height: 16),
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
          const SizedBox(height: 18),
          FilledButton(
            onPressed: busy ? null : _login,
            child: Text(widget.state.busy ? 'Đang xử lý…' : 'Đăng nhập'),
          ),
        ],
        if (widget.state.message case final message?)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(
              message,
              style: const TextStyle(color: Color(0xFFFFD7CE), fontSize: 13),
            ),
          ),
        if (widget.state.retry)
          TextButton(
            onPressed: () => ref.invalidate(authProvider),
            style: TextButton.styleFrom(foregroundColor: muted),
            child: const Text('Thử khôi phục phiên'),
          ),
      ],
    );
    Widget dots() => Semantics(
      label: 'Đã nhập ${pin.length} trên 4 số PIN',
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: List.generate(
          4,
          (i) => Container(
            width: 20,
            height: 20,
            margin: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(color: muted, width: 2),
              color: i < pin.length ? gold : Colors.transparent,
            ),
          ),
        ),
      ),
    );
    Widget keypad() => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var row = 0; row < 4; row++)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              children: [
                for (var col = 0; col < 3; col++) ...[
                  if (col > 0) const SizedBox(width: 10),
                  Expanded(
                    child: row == 3 && col == 0
                        ? const SizedBox(height: 64)
                        : SizedBox(
                            height: 64,
                            child: Material(
                              color: Colors.white.withValues(alpha: .1),
                              borderRadius: BorderRadius.circular(17),
                              clipBehavior: Clip.antiAlias,
                              child: InkWell(
                                onTap:
                                    busy || selected == null || selected.locked
                                    ? null
                                    : row == 3 && col == 2
                                    ? () => setState(() {
                                        if (pin.isNotEmpty) {
                                          pin = pin.substring(
                                            0,
                                            pin.length - 1,
                                          );
                                        }
                                      })
                                    : () => _digit(
                                        row == 3 ? '0' : '${row * 3 + col + 1}',
                                      ),
                                child: Center(
                                  child: row == 3 && col == 2
                                      ? const Icon(
                                          Icons.backspace_outlined,
                                          color: Colors.white,
                                          size: 25,
                                        )
                                      : Text(
                                          row == 3
                                              ? '0'
                                              : '${row * 3 + col + 1}',
                                          style: const TextStyle(
                                            fontSize: 26,
                                            color: Colors.white,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                ),
                              ),
                            ),
                          ),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
    Widget switcher() => Padding(
      padding: const EdgeInsets.only(top: 10),
      child: TextButton(
        onPressed: busy
            ? null
            : () => setState(() {
                manual = !manual;
                account = null;
                pin = '';
              }),
        style: TextButton.styleFrom(foregroundColor: muted),
        child: Text(
          manual
              ? 'Chọn nhân viên và nhập PIN'
              : 'Đăng nhập bằng tên tài khoản',
        ),
      ),
    );
    Widget offline() => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 20),
        Text(
          userMessage(roster.error),
          style: const TextStyle(color: Color(0xFFFFD7CE), fontSize: 13),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: roster.isLoading
              ? null
              : () => ref.invalidate(loginDeskProvider),
          style: OutlinedButton.styleFrom(
            foregroundColor: Colors.white,
            side: const BorderSide(color: muted),
          ),
          icon: const Icon(Icons.refresh, size: 18),
          label: Text(roster.isLoading ? 'Đang thử lại…' : 'Thử lại'),
        ),
      ],
    );
    if (widget.state.deviceCode case final code?) {
      return Scaffold(
        backgroundColor: pine,
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(22),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 430),
                child: _Waiting(code),
              ),
            ),
          ),
        ),
      );
    }
    return Scaffold(
      backgroundColor: pine,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) {
            final wide = box.maxWidth >= 820;
            if (wide && pinMode) {
              return Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 820),
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Row(
                      children: [
                        Expanded(
                          flex: 5,
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              brand(),
                              const SizedBox(height: 24),
                              people(),
                              switcher(),
                              const SizedBox(height: 12),
                              const Text(
                                'Nhập PIN của bạn. Không chia sẻ mã với người khác.',
                                style: TextStyle(fontSize: 12, color: muted),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 48),
                        Expanded(
                          flex: 4,
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              dots(),
                              const SizedBox(height: 22),
                              keypad(),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }
            return SingleChildScrollView(
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: box.maxHeight),
                child: Align(
                  alignment: Alignment.topCenter,
                  child: SizedBox(
                    width: wide ? 430 : box.maxWidth,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(22, 22, 22, 18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          brand(),
                          const SizedBox(height: 18),
                          people(),
                          if (pinMode) ...[
                            const SizedBox(height: 29),
                            dots(),
                            SizedBox(
                              height: (box.maxHeight - 635).clamp(28, 194),
                            ),
                            keypad(),
                            const SizedBox(height: 10),
                            const Text(
                              'Nhập PIN của bạn. Không chia sẻ mã với người khác.',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 12, color: muted),
                            ),
                          ],
                          if (roster.hasError) offline(),
                          if (users.isNotEmpty) switcher(),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Máy mới: hiện mã để quản lý đối chiếu. Được duyệt thì tự quay lại ô PIN.
class _Waiting extends ConsumerWidget {
  const _Waiting(this.code);
  final String code;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    const muted = Color(0xFFBFD3CA);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Chờ quản lý duyệt máy này',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 24,
            height: 1.3,
            fontWeight: FontWeight.w700,
            color: Colors.white,
          ),
        ),
        const SizedBox(height: 8),
        const Text(
          'Máy mới chỉ cần duyệt một lần. Đọc mã này cho quản lý:',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 14, color: muted),
        ),
        const SizedBox(height: 22),
        Text(
          '${code.substring(0, 3)} ${code.substring(3)}',
          semanticsLabel: 'Mã máy $code',
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 44,
            letterSpacing: 4,
            fontWeight: FontWeight.w700,
            color: gold,
          ),
        ),
        const SizedBox(height: 22),
        const Text(
          'Quản lý mở Điều hành ca, chọn Duyệt máy, đối chiếu mã rồi bấm Duyệt. '
          'Màn này tự chuyển khi được duyệt.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13, height: 1.5, color: muted),
        ),
        const SizedBox(height: 18),
        TextButton(
          onPressed: () => ref.read(authProvider.notifier).leaveWaiting(),
          style: TextButton.styleFrom(foregroundColor: muted),
          child: const Text('Nhập lại tài khoản'),
        ),
      ],
    );
  }
}
