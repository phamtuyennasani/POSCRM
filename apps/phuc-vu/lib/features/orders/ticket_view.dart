import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import '../dining/actions.dart';
import '../dining/notices_sheet.dart';
import '../dining/providers.dart';
import '../menu/draft_controller.dart';
import '../menu/menu_page.dart';
import 'line_sheet.dart';
import 'order.dart';
import 'service_tools.dart';
import 'return_sheet.dart';
import 'table_actions.dart';

class TicketView extends ConsumerStatefulWidget {
  const TicketView(this.id, {super.key, this.onMenu, this.onBack});
  final void Function(bool)? onMenu;
  final VoidCallback? onBack;
  final String id;
  @override
  ConsumerState<TicketView> createState() => _TicketViewState();
}

class _TicketViewState extends ConsumerState<TicketView> {
  final keys = <String, String>{};

  Future<void> _return(Ticket t, OrderLine item) async {
    final result = await showServiceSheet<ReturnSelection>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => ReturnSheet(item),
    );
    if (result == null || !mounted) return;
    await perform(
      context,
      ref,
      (repo) => repo.returnItem(
        t,
        item,
        quantity: result.quantity,
        restock: result.restock,
        reason: result.reason,
      ),
      orderId: t.id,
      success: 'Đã cập nhật số món trả lại.',
    );
  }

  Future<void> _updateLine(Ticket t, OrderLine item) async {
    final result = await showServiceSheet<LineChange>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => LineSheet(item),
    );
    if (result == null || !mounted) return;
    await perform(
      context,
      ref,
      (repo) => item.draft
          ? repo.edit(t, item, quantity: result.amount, note: result.note)
          : repo.serve(t, item, result.amount),
      orderId: t.id,
      success: item.draft ? 'Đã sửa món.' : 'Đã ghi nhận mang món ra.',
    );
  }

  Future<void> _delete(Ticket t, OrderLine item) async {
    if (!await confirm(
          context,
          'Bỏ món chưa gửi?',
          '${qty(item.quantity)} × ${item.name}',
          'Bỏ món',
        ) ||
        !mounted) {
      return;
    }
    await perform(context, ref, (repo) => repo.remove(t, item), orderId: t.id);
  }

  Future<void> _dispatch(Ticket t, {bool print = false}) async {
    final label = print ? 'In tạm tính' : 'Gửi bếp';
    final message = print
        ? 'In phiếu cho ${t.title} · ${money(t.amountDue)}? Phiếu này chưa xác nhận thanh toán.'
        : 'Gửi toàn bộ ${t.drafts} dòng chưa gửi của ${t.title}?\n\n${t.lines.where((l) => l.draft).map((l) => "${qty(l.quantity)} × ${l.name}").join("\n")}';
    if (!await confirm(context, label, message, label) || !mounted) return;
    final request = '$label:${t.version}';
    final key = keys.putIfAbsent(request, () => const Uuid().v4());
    final ok = await perform(
      context,
      ref,
      (repo) async {
        if (print) {
          await repo.printBill(t, key: key);
        } else {
          await repo.send(t, key: key);
        }
      },
      orderId: t.id,
      success: print
          ? 'Đã gửi lệnh in tạm tính.'
          : 'Đã chuyển món cho khu chế biến.',
    );
    if (ok) keys.remove(request);
  }

  void _showTools(Ticket t, TableAction mode) {
    showServiceSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => TableSheet(t, mode),
    );
  }

  Future<void> _openTools(Ticket t, bool canPrint) async {
    final choice = await showServiceSheet<String>(
      context: context,
      builder: (ctx) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SheetTitle('Thao tác với ${t.title}'),
            ListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 4),
              title: const Text(
                'In tạm tính',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: const Text(
                'Cho khách xem tổng tiền trước khi thanh toán',
                style: TextStyle(fontSize: 12, color: quiet),
              ),
              enabled: canPrint,
              onTap: canPrint ? () => Navigator.pop(ctx, 'print') : null,
            ),
            const Divider(),
            ListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 4),
              title: const Text(
                'Ghi chú bàn',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: const Text(
                'Bếp thấy ghi chú trên phiếu của bàn',
                style: TextStyle(fontSize: 12, color: quiet),
              ),
              onTap: () => Navigator.pop(ctx, 'note'),
            ),
            for (final action in TableAction.values) ...[
              const Divider(),
              ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                title: Text(
                  action.label,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(switch (action) {
                  TableAction.move => 'Sang bàn trống, giữ nguyên món đã gửi',
                  TableAction.attach =>
                    'Thêm bàn trống, dùng chung đơn hiện tại',
                  TableAction.merge => 'Gộp món và các bàn vào cùng một đơn',
                  TableAction.split => 'Chuyển một số món sang đơn riêng',
                }, style: const TextStyle(fontSize: 12, color: quiet)),
                enabled:
                    t.tables.isNotEmpty &&
                    (action != TableAction.split || t.lines.isNotEmpty),
                onTap:
                    t.tables.isEmpty ||
                        action == TableAction.split && t.lines.isEmpty
                    ? null
                    : () => Navigator.pop(ctx, action.name),
              ),
            ],
          ],
        ),
      ),
    );
    if (!mounted || choice == null) return;
    if (choice == 'note') {
      await editTableNote(context, ref, t);
    } else if (choice == 'print') {
      await _dispatch(t, print: true);
    } else {
      _showTools(t, TableAction.values.byName(choice));
    }
  }

  @override
  Widget build(BuildContext context) {
    final id = widget.id;
    final resource = ref.watch(ticketProvider(id));
    final draft = ref.watch(draftProvider(id));
    final t = resource.value;
    final busy = ref.watch(writingProvider);
    if (t == null) {
      if (resource.hasError) {
        return RetryView(
          resource.error,
          () => ref.invalidate(ticketProvider(id)),
        );
      }
      return const Center(child: CircularProgressIndicator());
    }
    final local = draft.value?.items.length ?? 0;
    final canEdit =
        !busy && !resource.isLoading && !resource.hasError && t.open;
    final clear = local == 0 && draft.hasValue;
    final canPrint =
        canEdit && clear && t.drafts == 0 && t.lines.any((l) => !l.cancelled);
    void openMenu({bool showDraft = false}) {
      if (widget.onMenu != null) {
        widget.onMenu!(showDraft);
        return;
      }
      Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => MenuPage(id, showDraft: showDraft),
        ),
      );
    }

    final requests = (ref.watch(requestsProvider).value ?? const [])
        .where((r) => r.food && r.orderId == t.id)
        .toList();
    final drafts = t.lines.where((l) => l.draft).toList();
    final batches = <DateTime?, List<OrderLine>>{};
    for (final item in t.lines.where((l) => !l.draft)) {
      batches.putIfAbsent(item.sent, () => []).add(item);
    }
    final times = batches.keys.toList()
      ..sort(
        (a, b) => a == null
            ? 1
            : b == null
            ? -1
            : b.compareTo(a),
      );
    Widget lineRow(OrderLine item) => _LineRow(
      item,
      onChange: canEdit && (item.draft || item.canServe)
          ? () => _updateLine(t, item)
          : null,
      onReturn: canEdit && item.returnable > 0 ? () => _return(t, item) : null,
      onDelete: canEdit && item.draft ? () => _delete(t, item) : null,
      onQuantity: !canEdit
          ? null
          : (amount) async {
              if (amount <= 0) {
                await _delete(t, item);
                return;
              }
              await perform(
                context,
                ref,
                (repo) => repo.edit(t, item, quantity: amount, note: item.note),
                orderId: t.id,
              );
            },
    );
    return ColoredBox(
      color: paper,
      child: Column(
        children: [
          Container(
            color: pine,
            padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
            child: Row(
              children: [
                if (widget.onBack != null) ...[
                  IconButton(
                    tooltip: 'Về phòng bàn',
                    onPressed: widget.onBack,
                    style: IconButton.styleFrom(
                      backgroundColor: Colors.white.withValues(alpha: .1),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    icon: const Icon(Icons.chevron_left, color: Colors.white),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        t.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 20,
                          height: 1.3,
                          fontWeight: FontWeight.w700,
                          color: Colors.white,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [
                          '${t.guests} khách',
                          if (t.staff.isNotEmpty) '${t.staff} phụ trách',
                          if (t.opened != null) 'ngồi ${elapsed(t.opened)}',
                        ].join(' · '),
                        style: const TextStyle(
                          fontSize: 11,
                          color: Color(0xFFBFD3CA),
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Thao tác bàn',
                  onPressed: canEdit && clear
                      ? () => _openTools(t, canPrint)
                      : null,
                  style: IconButton.styleFrom(
                    backgroundColor: Colors.white.withValues(alpha: .1),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.more_horiz, color: Colors.white),
                ),
              ],
            ),
          ),
          if (resource.hasError)
            ListTile(
              tileColor: peach,
              title: const Text('Chưa cập nhật được đơn'),
              trailing: TextButton(
                onPressed: () => ref.invalidate(ticketProvider(id)),
                child: const Text('Tải lại'),
              ),
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                try {
                  ref.invalidate(ticketProvider(id));
                  await ref.read(ticketProvider(id).future);
                } catch (_) {
                  /* Nút tải lại */
                }
              },
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(12),
                children: [
                  Tooltip(
                    message: 'Ghi chú bàn',
                    child: InkWell(
                      borderRadius: BorderRadius.circular(15),
                      onTap: canEdit && clear
                          ? () => editTableNote(context, ref, t)
                          : null,
                      child: AppSurface(
                        padding: const EdgeInsets.all(12),
                        child: Row(
                          children: [
                            const Text(
                              'Ghi chú cả bàn',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: warm,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                t.note.isEmpty
                                    ? 'Thêm ghi chú cho bàn'
                                    : t.note,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: t.note.isEmpty
                                      ? quiet
                                      : const Color(0xFF9A3B12),
                                  fontWeight: t.note.isEmpty
                                      ? FontWeight.w400
                                      : FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  for (final request in requests)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: AppSurface(
                        color: lavender,
                        borderColor: const Color(0xFFD4C0FA),
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 26,
                                  height: 26,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: violet,
                                    borderRadius: BorderRadius.circular(7),
                                  ),
                                  child: const ServiceIcon(
                                    ServiceSymbol.qrHeader,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    'Khách gọi qua mã QR · ${timeOf(request.created)}',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: violet,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            const Divider(color: Color(0xFFE5D9FB)),
                            for (final dish in request.lines)
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 9,
                                ),
                                child: Row(
                                  children: [
                                    const ServiceIcon(ServiceSymbol.qrDish),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            '${dish.quantity} × ${dish.name}',
                                            style: const TextStyle(
                                              fontSize: 14,
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          if (dish.note.isNotEmpty)
                                            Text(
                                              dish.note,
                                              style: const TextStyle(
                                                fontSize: 12,
                                                color: warm,
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                    Text(
                                      money(dish.price * dish.quantity)
                                          .replaceAll('đ', ''),
                                      style: const TextStyle(
                                        color: quiet,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            const Text(
                              'Ra bàn hỏi lại khách. Xác nhận xong món mới vào bếp. Chưa tính vào tạm tính.',
                              style: TextStyle(
                                fontSize: 12,
                                color: violet,
                                height: 1.5,
                              ),
                            ),
                            const SizedBox(height: 10),
                            FilledButton(
                              onPressed: busy
                                  ? null
                                  : () => reviewGuestRequest(
                                      context,
                                      ref,
                                      request,
                                    ),
                              style: FilledButton.styleFrom(
                                backgroundColor: violet,
                                minimumSize: const Size(44, 46),
                              ),
                              child: const Text('Xác nhận với khách'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (drafts.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: AppSurface(
                        color: const Color(0xFFFFFAF0),
                        borderColor: amberLine,
                        dashed: true,
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    'Chưa gửi bếp',
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: warm,
                                    ),
                                  ),
                                ),
                                Text(
                                  'sửa, xóa tự do',
                                  style: TextStyle(fontSize: 11, color: warm),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            const Divider(color: Color(0xFFF4E5C4)),
                            for (final item in drafts) ...[
                              lineRow(item),
                              if (item.replaceable)
                                _soldOut(t, item, canEdit && clear),
                            ],
                          ],
                        ),
                      ),
                    ),
                  for (final (index, sent) in times.indexed)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: AppSurface(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              sent == null
                                  ? 'Món đã gọi'
                                  : 'Lần ${times.length - index} · gửi ${timeOf(sent)}',
                              style: const TextStyle(
                                fontSize: 12,
                                color: quiet,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 5),
                            for (final item in batches[sent]!) ...[
                              const Divider(color: Color(0xFFF0EDE6)),
                              lineRow(item),
                              if (item.replaceable)
                                _soldOut(t, item, canEdit && clear),
                            ],
                          ],
                        ),
                      ),
                    ),
                  if (t.lines.isEmpty && requests.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 60),
                      child: Column(
                        children: [
                          Icon(
                            Icons.restaurant_menu,
                            size: 36,
                            color: greenLine,
                          ),
                          SizedBox(height: 14),
                          Text(
                            'Bàn chưa gọi món.',
                            style: TextStyle(color: quiet),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
          Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 14),
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(top: BorderSide(color: line)),
            ),
            child: SafeArea(
              top: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (!t.open)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        t.status == 'COMPLETED' ? 'Đã thu xong' : 'Đơn đã đóng',
                      ),
                      trailing: TextButton(
                        onPressed: () =>
                            ref.read(selectedProvider.notifier).select(null),
                        child: const Text('Về phòng bàn'),
                      ),
                    )
                  else ...[
                    if (local > 0 || draft.hasError)
                      InkWell(
                        onTap: busy ? null : () => openMenu(showDraft: true),
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(
                            draft.hasError
                                ? 'Không đọc được nháp · Thử lại'
                                : draft.value?.pending == true
                                ? 'Có lần gửi chưa xác nhận · Kiểm tra'
                                : '$local dòng đang lưu trên máy · Xem nháp',
                            style: const TextStyle(
                              color: warm,
                              fontWeight: FontWeight.w600,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ),
                    if (t.call != null) PaymentButton(t, enabled: canEdit),
                    if (t.paid > 0 || t.deposit > 0)
                      Text(
                        [
                          'Tổng ${money(t.total)}',
                          if (t.deposit > 0) 'Cọc ${money(t.deposit)}',
                          if (t.paid > 0) 'Đã trả ${money(t.paid)}',
                        ].join(' · '),
                        style: const TextStyle(color: quiet, fontSize: 12),
                      ),
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Tạm tính',
                            style: TextStyle(color: quiet, fontSize: 13),
                          ),
                        ),
                        Text(
                          money(t.amountDue),
                          style: const TextStyle(
                            fontSize: 21,
                            fontWeight: FontWeight.w700,
                            color: ink,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          flex: 2,
                          child: OutlinedButton(
                            onPressed: busy ? null : openMenu,
                            child: const Text('Gọi món'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          flex: 3,
                          child: t.call == null && t.canCall && clear
                              ? PaymentButton(t, enabled: canEdit)
                              : FilledButton(
                                  onPressed: canEdit && clear && t.drafts > 0
                                      ? () => _dispatch(t)
                                      : null,
                                  child: Text(
                                    t.drafts == 0
                                        ? 'Gửi bếp'
                                        : 'Gửi bếp · ${t.drafts}',
                                  ),
                                ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _soldOut(Ticket ticket, OrderLine item, bool enabled) => Row(
    children: [
      const Expanded(
        child: Text(
          'Bếp báo hết món',
          style: TextStyle(fontSize: 12, color: danger),
        ),
      ),
      TextButton(
        onPressed: enabled
            ? () => replaceSoldOut(context, ref, ticket, item)
            : null,
        child: const Text('Đổi món'),
      ),
    ],
  );
}

class _LineRow extends StatelessWidget {
  const _LineRow(
    this.item, {
    this.onChange,
    this.onDelete,
    this.onReturn,
    this.onQuantity,
  });
  final OrderLine item;
  final VoidCallback? onChange, onDelete, onReturn;
  final ValueChanged<num>? onQuantity;
  @override
  Widget build(BuildContext context) {
    final l = item;
    final detail = [
      if (l.subtitle.isNotEmpty) l.subtitle,
      if (l.priority) 'Ưu tiên',
      if (l.takeaway) 'Mang đi',
      if (l.note.isNotEmpty) l.note,
    ];
    if (l.draft) {
      return InkWell(
        onTap: onChange,
        onLongPress: onDelete,
        borderRadius: BorderRadius.circular(10),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(
            children: [
              Expanded(
                child: Tooltip(
                  message: 'Chạm để sửa · Giữ để bỏ món',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${qty(l.quantity)}${l.weight ? " ${l.unit}" : ""} × ${l.name}',
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (detail.isNotEmpty)
                        Text(
                          detail.join(' · '),
                          style: const TextStyle(color: quiet, fontSize: 12),
                        ),
                      Text(
                        money(l.amount).replaceAll('đ', ''),
                        style: const TextStyle(color: quiet, fontSize: 12),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 10),
              if (l.weight)
                TextButton(onPressed: onChange, child: const Text('Sửa'))
              else
                AppSurface(
                  radius: 12,
                  padding: EdgeInsets.zero,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: 'Giảm ${l.name}',
                        onPressed: onQuantity == null
                            ? null
                            : () => onQuantity!(l.quantity - 1),
                        icon: const Icon(Icons.remove, size: 16),
                      ),
                      Text(
                        qty(l.quantity),
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                      IconButton(
                        tooltip: 'Tăng ${l.name}',
                        onPressed: onQuantity == null || l.quantity >= 999
                            ? null
                            : () => onQuantity!(l.quantity + 1),
                        icon: const Icon(Icons.add, size: 16),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      );
    }
    final statusColor = l.cancelled || l.waitingWeight
        ? danger
        : l.draft || l.status == 'PREPARING'
        ? warm
        : l.status == 'SERVED'
        ? quiet
        : jade;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${qty(l.quantity)}${l.weight ? " ${l.unit}" : ""} × ${l.name}',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        decoration: l.cancelled
                            ? TextDecoration.lineThrough
                            : null,
                      ),
                    ),
                    if (detail.isNotEmpty)
                      Text(
                        detail.join(' · '),
                        style: const TextStyle(color: quiet, fontSize: 12),
                      ),
                    for (final c in l.children)
                      Text(
                        '${qty(c.quantity)} × ${c.name} · ${c.statusText}',
                        style: const TextStyle(color: quiet, fontSize: 12),
                      ),
                    if (l.returned > 0)
                      Text(
                        'Trả ${qty(l.returned)}',
                        style: const TextStyle(color: quiet, fontSize: 11),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 120),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    if (!l.draft)
                      StatusPill(
                        l.waitingWeight ? 'Chờ cân' : l.statusText,
                        color: statusColor,
                        background: l.cancelled || l.waitingWeight
                            ? const Color(0xFFFDEBE9)
                            : l.status == 'PREPARING'
                            ? peach
                            : l.status == 'SERVED'
                            ? paper
                            : mint,
                      ),
                    const SizedBox(height: 3),
                    Text(
                      '${l.waitingWeight ? "≈ " : ""}${money(l.amount).replaceAll('đ', '')}',
                      style: const TextStyle(color: quiet, fontSize: 13),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (l.canServe || l.returnable > 0)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                children: [
                  if (l.canServe)
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: onChange,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: jade,
                          backgroundColor: paleMint,
                          minimumSize: const Size(40, 40),
                          side: const BorderSide(color: greenLine),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        icon: const Icon(Icons.check, size: 16),
                        label: const Text('Đã mang ra'),
                      ),
                    ),
                  if (l.returnable > 0)
                    IconButton(
                      tooltip: 'Trả món',
                      onPressed: onReturn,
                      icon: const Icon(
                        Icons.assignment_return_outlined,
                        size: 19,
                      ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
