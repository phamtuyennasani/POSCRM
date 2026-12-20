import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../core/display.dart';
import '../auth/auth_controller.dart';
import '../orders/ticket_view.dart';
import '../attendance/clock_page.dart';
import '../menu/menu_page.dart';
import 'arrivals.dart';
import 'inbox.dart';
import 'actions.dart';
import 'floor_view.dart';
import 'models.dart';
import 'providers.dart';
import 'notices_sheet.dart';

class Workspace extends ConsumerStatefulWidget {
  const Workspace({super.key});
  @override
  ConsumerState<Workspace> createState() => _WorkspaceState();
}

class _WorkspaceState extends ConsumerState<Workspace>
    with WidgetsBindingObserver {
  String? menuOrder;
  bool reviewDraft = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.invalidate(liveProvider);
      ref.invalidate(menuProvider);
      _refresh();
    }
  }

  void _refresh() {
    ref.invalidate(floorProvider);
    ref.invalidate(noticesProvider);
    ref.invalidate(requestsProvider);
    final id = ref.read(selectedProvider);
    if (id != null) ref.invalidate(ticketProvider(id));
  }

  Future<void> _pick(DiningTable table) async {
    if (ref.read(writingProvider)) return;
    String? id;
    if (!table.occupied) {
      final data = await showModalBottomSheet<({int guests, String note})>(
        context: context,
        useSafeArea: true,
        isScrollControlled: true,
        builder: (context) => _OpenTable(table),
      );
      if (data == null || !mounted) return;
      final key = const Uuid().v4();
      await perform(context, ref, (repo) async {
        id = await repo.open(table.id, data.guests, data.note, key: key);
      });
    } else if (table.orders.length == 1) {
      id = table.orders.single;
    } else {
      final plans = ref.read(floorProvider).value?.tickets(table) ?? [];
      id = await showModalBottomSheet<String>(
        context: context,
        useSafeArea: true,
        showDragHandle: true,
        builder: (ctx) => SafeArea(
          child: ListView(
            shrinkWrap: true,
            children: [
              ListTile(
                title: Text(
                  '${table.name} · Chọn đơn',
                  style: Theme.of(ctx).textTheme.titleLarge,
                ),
              ),
              for (final ticket in plans)
                ListTile(
                  title: Text(ticket.code),
                  subtitle: Text('${ticket.guests} khách'),
                  trailing: Text(money(ticket.amount)),
                  onTap: () => Navigator.pop(ctx, ticket.id),
                ),
            ],
          ),
        ),
      );
    }
    if (id != null && mounted) ref.read(selectedProvider.notifier).select(id);
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(awakeProvider);
    final live = ref.watch(liveProvider);
    final user = ref.watch(sessionProvider);
    final id = ref.watch(selectedProvider);
    final wide = MediaQuery.sizeOf(context).width >= 820;
    final detail = id != null && !wide;
    final busy = ref.watch(writingProvider);
    final notices = ref.watch(noticesProvider).value ?? const <ServiceNotice>[];
    final visible = inboxIds(
      notices,
      ref.watch(requestsProvider).value ?? const [],
    );
    final waiting = visible
        .difference(ref.watch(seenProvider).value ?? {})
        .length;
    final inMenu = wide && id != null && menuOrder == id;
    void closePane() => setState(() {
      menuOrder = null;
      reviewDraft = false;
    });
    void select(String next) {
      closePane();
      ref.read(selectedProvider.notifier).select(next);
    }

    final actions = <Widget>[
      IconButton(
        tooltip: 'Khách đặt bàn',
        icon: const Icon(Icons.event_available_outlined),
        onPressed: busy
            ? null
            : () async {
                final next = await Navigator.push(
                  context,
                  MaterialPageRoute<String>(builder: (_) => const Arrivals()),
                );
                if (next != null && mounted) select(next);
              },
      ),
      IconButton(
        tooltip: 'Thông báo',
        onPressed: busy
            ? null
            : () async {
                ref.read(seenProvider.notifier).mark(visible);
                final next = await showModalBottomSheet<String>(
                  context: context,
                  showDragHandle: true,
                  isScrollControlled: true,
                  useSafeArea: true,
                  builder: (_) => const NoticesSheet(),
                );
                if (next != null && mounted) select(next);
              },
        icon: Badge.count(
          count: waiting,
          isLabelVisible: waiting > 0,
          child: const Icon(Icons.notifications_none_rounded),
        ),
      ),
      IconButton(
        tooltip: 'Tài khoản',
        onPressed: busy
            ? null
            : () async {
                final choice = await showModalBottomSheet<String>(
                  context: context,
                  showDragHandle: true,
                  useSafeArea: true,
                  builder: (ctx) => SafeArea(
                    child: SingleChildScrollView(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          ListTile(
                            leading: const Icon(
                              Icons.account_circle_outlined,
                              color: jade,
                            ),
                            title: Text(user.name),
                            subtitle: Text(
                              'Phục vụ · ${user.branchName ?? "Chi nhánh"}',
                            ),
                          ),
                          const Divider(),
                          if (user.qrAttendanceEnabled)
                            ListTile(
                              leading: const Icon(Icons.qr_code_scanner),
                              title: const Text('Chấm công QR'),
                              onTap: () => Navigator.pop(ctx, 'clock'),
                            ),
                          ListTile(
                            leading: const Icon(
                              Icons.logout_rounded,
                              color: danger,
                            ),
                            title: const Text(
                              'Đăng xuất',
                              style: TextStyle(color: danger),
                            ),
                            onTap: () => Navigator.pop(ctx, 'logout'),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
                if (!context.mounted) return;
                if (choice == 'logout') {
                  await ref.read(authProvider.notifier).logout();
                }
                if (choice == 'clock' &&
                    user.qrAttendanceEnabled &&
                    context.mounted) {
                  await Navigator.push(
                    context,
                    MaterialPageRoute<void>(builder: (_) => const ClockPage()),
                  );
                }
              },
        icon: const Icon(Icons.account_circle_outlined),
      ),
    ];
    final offline = live.hasError || live.value == Connection.offline;
    final floor = FloorView(onPick: _pick);
    void back() => ref.read(selectedProvider.notifier).select(null);
    return PopScope(
      canPop: !inMenu && !detail && !busy,
      onPopInvokedWithResult: (popped, _) {
        if (!popped && !busy) {
          if (inMenu) {
            closePane();
          } else if (detail) {
            back();
          }
        }
      },
      child: Scaffold(
        appBar: AppBar(
          leading: detail
              ? IconButton(
                  tooltip: 'Về phòng bàn',
                  icon: const Icon(Icons.arrow_back),
                  onPressed: busy ? null : back,
                )
              : null,
          title: Text(
            detail ? 'Chi tiết đơn' : 'Phòng bàn',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          actions: [
            if (MediaQuery.sizeOf(context).width >= 390)
              IconButton(
                tooltip: 'Làm mới',
                onPressed: _refresh,
                icon: const Icon(Icons.refresh_rounded),
              ),
            if (!wide) ...actions,
            const SizedBox(width: 6),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 9,
                ),
                color: offline ? peach : Colors.white,
                child: Row(
                  children: [
                    Icon(
                      offline
                          ? Icons.wifi_off_rounded
                          : Icons.storefront_outlined,
                      size: 17,
                      color: offline ? warm : jade,
                    ),
                    const SizedBox(width: 7),
                    Expanded(
                      child: Text(
                        offline
                            ? 'Mất kết nối · Đang thử lại'
                            : (user.branchName ?? 'Chi nhánh'),
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: offline ? warm : pine,
                          fontWeight: FontWeight.w600,
                          fontSize: 13,
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        'Phục vụ · ${user.name}',
                        style: const TextStyle(fontSize: 13, color: quiet),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
              if (busy)
                const LinearProgressIndicator(minHeight: 2)
              else
                const Divider(),
              Expanded(
                child: Row(
                  children: [
                    if (wide)
                      Material(
                        color: Colors.white,
                        child: SizedBox(
                          width: 62,
                          child: ListView(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            children: [
                              IconButton(
                                tooltip: 'Phòng bàn',
                                icon: Icon(
                                  Icons.table_restaurant_outlined,
                                  color: inMenu ? quiet : jade,
                                ),
                                onPressed: busy ? null : closePane,
                              ),
                              const Divider(height: 18),
                              ...actions,
                            ],
                          ),
                        ),
                      ),
                    if (wide) const VerticalDivider(width: 1, color: line),
                    if (!detail)
                      Expanded(
                        child: inMenu
                            ? MenuPage(
                                id,
                                key: ValueKey((id, reviewDraft)),
                                showDraft: reviewDraft,
                                closePane: closePane,
                              )
                            : floor,
                      ),
                    if (wide) const VerticalDivider(width: 1, color: line),
                    if (id != null)
                      Flexible(
                        flex: 1,
                        fit: FlexFit.tight,
                        child: TicketView(
                          id,
                          key: ValueKey(id),
                          onMenu: wide
                              ? (review) => setState(() {
                                  menuOrder = id;
                                  reviewDraft = review;
                                })
                              : null,
                        ),
                      )
                    else if (wide)
                      const Expanded(
                        child: Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.receipt_long_outlined,
                                size: 38,
                                color: quiet,
                              ),
                              SizedBox(height: 12),
                              Text(
                                'Chọn bàn để xem đơn',
                                style: TextStyle(color: quiet, fontSize: 17),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OpenTable extends StatefulWidget {
  const _OpenTable(this.table);
  final DiningTable table;
  @override
  State<_OpenTable> createState() => _OpenTableState();
}

class _OpenTableState extends State<_OpenTable> {
  late int guests = widget.table.seats == 1 ? 1 : 2;
  final note = TextEditingController();
  @override
  void dispose() {
    note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        20,
        24,
        20,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            'Mở ${widget.table.name}',
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              const Expanded(child: Text('Số khách')),
              Counter(guests, (n) => setState(() => guests = n), max: 500),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: note,
            decoration: const InputDecoration(labelText: 'Ghi chú cho bàn'),
            maxLength: 500,
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(context, (guests: guests, note: note.text)),
            child: const Text('Mở bàn'),
          ),
        ],
      ),
    ),
  );
}
