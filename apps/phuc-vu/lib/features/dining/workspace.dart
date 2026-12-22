import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import '../../core/widgets.dart';
import 'account_page.dart';
import '../orders/ticket_view.dart';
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
  bool picking = false;
  int tab = 0;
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
    if (ref.read(writingProvider) || picking) return;
    picking = true;
    try {
      await _pickTable(table);
    } finally {
      picking = false;
    }
  }

  Future<void> _pickTable(DiningTable table) async {
    final plan = ref.read(floorProvider).value;
    if (!table.occupied && plan?.bookings[table.id] != null) {
      try {
        final bookings = await ref.read(bookingsProvider.future);
        if (!mounted) return;
        final booking = bookings
            .where((b) => b.tableId == table.id)
            .firstOrNull;
        if (booking == null) {
          ref.invalidate(floorProvider);
          tell(context, 'Lịch đặt bàn vừa thay đổi. Chọn lại bàn.');
          return;
        }
        final id = await receiveReservation(context, ref, booking, plan!);
        if (mounted && id != null) {
          ref.read(selectedProvider.notifier).select(id);
        }
      } catch (e) {
        if (mounted) tell(context, userMessage(e));
      }
      return;
    }
    String? id;
    var opened = false;
    if (!table.occupied) {
      final data = await showServiceSheet<({int guests, String note})>(
        context: context,
        useSafeArea: true,
        isScrollControlled: true,
        builder: (context) => _OpenTable(table),
      );
      if (data == null || !mounted) return;
      final key = const Uuid().v4();
      await perform(context, ref, (repo) async {
        id = await repo.open(table.id, data.guests, data.note, key: key);
        opened = true;
      });
    } else if (table.orders.length == 1) {
      id = table.orders.single;
    } else {
      final plans = ref.read(floorProvider).value?.tickets(table) ?? [];
      id = await showServiceSheet<String>(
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
    if (id != null && mounted) {
      ref.read(selectedProvider.notifier).select(id);
      if (opened) {
        if (MediaQuery.sizeOf(context).width >= 820) {
          setState(() => menuOrder = id);
        } else {
          await Navigator.push(
            context,
            MaterialPageRoute<void>(builder: (_) => MenuPage(id!)),
          );
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(awakeProvider);
    final live = ref.watch(liveProvider);
    final user = ref.watch(sessionProvider);
    final id = ref.watch(selectedProvider);
    final wide = MediaQuery.sizeOf(context).width >= 820;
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
      setState(() => tab = 0);
      ref.read(selectedProvider.notifier).select(next);
    }

    void navigate(int next) {
      if (busy) return;
      if (next == 1) ref.read(seenProvider.notifier).mark(visible);
      setState(() {
        tab = next;
        menuOrder = null;
        reviewDraft = false;
      });
      if (next == 0) ref.read(selectedProvider.notifier).select(null);
    }

    Future<void> bookings() async {
      if (busy) return;
      final next = await Navigator.push(
        context,
        MaterialPageRoute<String>(builder: (_) => const Arrivals()),
      );
      if (next != null && mounted) select(next);
    }

    void back() => ref.read(selectedProvider.notifier).select(null);
    final offline = live.hasError || live.value == Connection.offline;
    final detail = tab == 0 && id != null && !wide;
    Widget content;
    if (tab == 1) {
      content = NoticesSheet(embedded: true, onPick: select);
    } else if (tab == 2) {
      content = const AccountPage();
    } else if (detail) {
      content = TicketView(id, key: ValueKey(id), onBack: busy ? null : back);
    } else {
      content = Row(
        children: [
          Expanded(
            child: inMenu
                ? MenuPage(
                    id,
                    key: ValueKey((id, reviewDraft)),
                    showDraft: reviewDraft,
                    closePane: closePane,
                  )
                : FloorView(
                    onPick: _pick,
                    onNotices: () => navigate(1),
                    onBookings: bookings,
                    unread: waiting,
                  ),
          ),
          if (wide) ...[
            const VerticalDivider(width: 1, color: line),
            SizedBox(
              width: (MediaQuery.sizeOf(context).width * .34).clamp(310, 410),
              child: id != null
                  ? TicketView(
                      id,
                      key: ValueKey(id),
                      onBack: busy ? null : back,
                      onMenu: (review) => setState(() {
                        menuOrder = id;
                        reviewDraft = review;
                      }),
                    )
                  : _Overview(onPick: _pick, onNotices: () => navigate(1)),
            ),
          ],
        ],
      );
    }
    return PopScope(
      canPop: tab == 0 && !inMenu && !detail && !busy,
      onPopInvokedWithResult: (popped, _) {
        if (popped || busy) return;
        if (tab != 0) {
          navigate(0);
        } else if (inMenu) {
          closePane();
        } else if (detail) {
          back();
        }
      },
      child: Scaffold(
        body: Row(
          children: [
            if (wide)
              ServiceNavigation(
                index: tab,
                count: waiting,
                rail: true,
                name: user.name,
                onSelect: busy ? null : navigate,
              ),
            Expanded(
              child: SafeArea(
                left: !wide,
                bottom: false,
                child: Column(
                  children: [
                    if (offline)
                      Container(
                        color: peach,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        child: const Row(
                          children: [
                            Icon(Icons.wifi_off_rounded, color: warm, size: 18),
                            SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Mất kết nối · Đang thử lại',
                                style: TextStyle(
                                  color: warm,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (busy) const LinearProgressIndicator(minHeight: 2),
                    Expanded(child: content),
                  ],
                ),
              ),
            ),
          ],
        ),
        bottomNavigationBar: !wide && !detail
            ? ServiceNavigation(
                index: tab,
                count: waiting,
                onSelect: busy ? null : navigate,
              )
            : null,
      ),
    );
  }
}

class _Overview extends ConsumerWidget {
  const _Overview({required this.onPick, required this.onNotices});
  final ValueChanged<DiningTable> onPick;
  final VoidCallback onNotices;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plan = ref.watch(floorProvider).value;
    final notices = ref.watch(noticesProvider).value ?? const <ServiceNotice>[];
    final requests = ref.watch(requestsProvider).value ?? const [];
    final mine =
        plan?.tables
            .where((t) => plan.tickets(t).any((o) => o.mine))
            .toList() ??
        <DiningTable>[];
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        AppSurface(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Bàn của tôi',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
              ),
              const SizedBox(height: 8),
              if (mine.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Text(
                    'Chưa có bàn bạn phụ trách.',
                    style: TextStyle(color: quiet, fontSize: 13),
                  ),
                ),
              for (final table in mine) ...[
                const Divider(),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(
                    table.name,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text(
                    '${plan!.tickets(table).fold(0, (n, o) => n + o.guests)} khách · ${money(plan.tickets(table).fold(0, (n, o) => n + o.amount))}',
                    style: const TextStyle(fontSize: 11, color: quiet),
                  ),
                  trailing: StatusPill(
                    plan.tickets(table).any((o) => o.provisional)
                        ? 'Chờ thanh toán'
                        : 'Có khách',
                    color: plan.tickets(table).any((o) => o.provisional)
                        ? warm
                        : jade,
                    background: plan.tickets(table).any((o) => o.provisional)
                        ? peach
                        : mint,
                  ),
                  onTap: () => onPick(table),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        AppSurface(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Thông báo mới',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: onNotices,
                    child: const Text('Xem hết'),
                  ),
                ],
              ),
              if (notices.isEmpty && requests.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Text(
                    'Chưa có thông báo.',
                    style: TextStyle(color: quiet, fontSize: 13),
                  ),
                ),
              for (final r in requests.take(3)) ...[
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  minLeadingWidth: 6,
                  leading: Icon(
                    Icons.circle,
                    color: r.food ? violet : gold,
                    size: 8,
                  ),
                  title: Text(
                    '${r.place} · ${r.title}',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  subtitle: Text(
                    timeOf(r.created),
                    style: const TextStyle(fontSize: 11),
                  ),
                  onTap: onNotices,
                ),
                const Divider(),
              ],
              for (final n in notices.take(5)) ...[
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  minLeadingWidth: 6,
                  leading: Icon(
                    Icons.circle,
                    color: n.waiting ? jade : blue,
                    size: 8,
                  ),
                  title: Text(
                    n.title,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  subtitle: Text(
                    timeOf(n.time),
                    style: const TextStyle(fontSize: 11),
                  ),
                  onTap: onNotices,
                ),
                const Divider(),
              ],
            ],
          ),
        ),
      ],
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
  late int guests = widget.table.seats.clamp(1, 500);
  final note = TextEditingController();
  bool withNote = false;
  @override
  void dispose() {
    note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        16,
        0,
        16,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          SheetTitle('Mở ${widget.table.name}'),
          const Text(
            'Số khách',
            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              OutlinedButton(
                onPressed: guests == 1 ? null : () => setState(() => guests--),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(60, 60),
                ),
                child: const Icon(Icons.remove, size: 22),
              ),
              SizedBox(
                width: 108,
                child: Text(
                  '$guests',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 40,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              OutlinedButton(
                onPressed: guests == 500
                    ? null
                    : () => setState(() => guests++),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(60, 60),
                ),
                child: const Icon(Icons.add, size: 22),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final n in [1, 2, 4, 6, 8, 10])
                SizedBox(
                  width: 46,
                  child: OutlinedButton(
                    onPressed: () => setState(() => guests = n),
                    style: OutlinedButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(44, 40),
                      backgroundColor: guests == n ? pine : Colors.white,
                      foregroundColor: guests == n ? Colors.white : ink,
                      side: BorderSide(color: guests == n ? pine : line),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                    child: Text('$n'),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),
          const AppSurface(
            color: paper,
            borderColor: Colors.transparent,
            padding: EdgeInsets.all(12),
            child: Text(
              'Bạn sẽ phụ trách bàn này. Kiểm tra số khách trước khi mở bàn.',
              style: TextStyle(fontSize: 13, color: quiet),
            ),
          ),
          if (withNote)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: TextField(
                controller: note,
                decoration: const InputDecoration(labelText: 'Ghi chú cho bàn'),
                maxLength: 500,
              ),
            )
          else
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => setState(() => withNote = true),
                icon: const Icon(Icons.edit_note, size: 18),
                label: const Text('Thêm ghi chú'),
              ),
            ),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: () =>
                Navigator.pop(context, (guests: guests, note: note.text)),
            child: const Text('Mở bàn và gọi món'),
          ),
        ],
      ),
    ),
  );
}
