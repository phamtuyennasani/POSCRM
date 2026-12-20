import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../../core/display.dart';
import '../dining/actions.dart';
import '../dining/providers.dart';
import '../menu/draft_controller.dart';
import '../menu/menu_page.dart';
import 'line_sheet.dart';
import 'order.dart';
import 'service_tools.dart';
import 'return_sheet.dart';
import 'table_actions.dart';

class TicketView extends ConsumerStatefulWidget {
  const TicketView(this.id, {super.key, this.onMenu});
  final void Function(bool)? onMenu;
  final String id;
  @override
  ConsumerState<TicketView> createState() => _TicketViewState();
}

class _TicketViewState extends ConsumerState<TicketView> {
  final keys = <String, String>{};

  Future<void> _return(Ticket t, OrderLine item) async {
    final result = await showModalBottomSheet<ReturnSelection>(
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
    final result = await showModalBottomSheet<LineChange>(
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
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => TableSheet(t, mode),
    );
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

    return ColoredBox(
      color: Colors.white,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 6, 10),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        t.title,
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w700,
                          color: pine,
                        ),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      Text(
                        [
                          t.code,
                          '${t.guests} khách',
                          if (t.staff.isNotEmpty) t.staff,
                        ].join(' · '),
                        style: const TextStyle(color: quiet, fontSize: 13),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Ghi chú bàn',
                  onPressed: canEdit && clear
                      ? () => editTableNote(context, ref, t)
                      : null,
                  icon: const Icon(Icons.edit_note_rounded),
                ),
                IconButton(
                  tooltip: 'In tạm tính',
                  onPressed: canPrint ? () => _dispatch(t, print: true) : null,
                  icon: const Icon(Icons.print_outlined),
                ),
                PopupMenuButton<TableAction>(
                  tooltip: 'Thao tác bàn',
                  enabled: canEdit && clear && t.tables.isNotEmpty,
                  onSelected: (mode) => _showTools(t, mode),
                  itemBuilder: (_) => [
                    for (final action in TableAction.values)
                      PopupMenuItem(
                        value: action,
                        enabled:
                            action != TableAction.split || t.lines.isNotEmpty,
                        child: Row(
                          children: [
                            Icon(action.icon, color: jade),
                            const SizedBox(width: 12),
                            Text(action.label),
                          ],
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const Divider(),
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
                  /* Hiện nút tải lại. */
                }
              },
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  if (t.note.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text(
                        'Ghi chú · ${t.note}',
                        style: const TextStyle(color: warm),
                      ),
                    ),
                  if (t.lines.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 60),
                      child: Center(
                        child: Text(
                          'Bàn chưa gọi món.',
                          style: TextStyle(color: quiet),
                        ),
                      ),
                    ),
                  for (final item in t.lines) ...[
                    _LineRow(
                      item,
                      onChange: canEdit && (item.draft || item.canServe)
                          ? () => _updateLine(t, item)
                          : null,
                      onReturn: canEdit && item.returnable > 0
                          ? () => _return(t, item)
                          : null,
                      onDelete: canEdit && item.draft
                          ? () => _delete(t, item)
                          : null,
                    ),
                    if (item.replaceable)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(
                          Icons.remove_shopping_cart_outlined,
                          color: warm,
                        ),
                        title: const Text(
                          'Bếp báo hết món',
                          style: TextStyle(color: warm),
                        ),
                        trailing: OutlinedButton(
                          onPressed: canEdit && clear
                              ? () => replaceSoldOut(context, ref, t, item)
                              : null,
                          child: const Text('Đổi món'),
                        ),
                      ),
                    const Divider(),
                  ],
                ],
              ),
            ),
          ),
          const Divider(),
          if (!t.open)
            ListTile(
              title: Text(
                t.status == 'COMPLETED' ? 'Đã thu xong' : 'Đơn đã đóng',
              ),
              trailing: TextButton(
                onPressed: () =>
                    ref.read(selectedProvider.notifier).select(null),
                child: const Text('Về phòng bàn'),
              ),
            )
          else
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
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
                      style: const TextStyle(color: quiet),
                    ),
                  Row(
                    children: [
                      const Expanded(child: Text('Còn phải trả')),
                      Text(
                        money(t.amountDue),
                        style: const TextStyle(
                          fontSize: 21,
                          fontWeight: FontWeight.bold,
                          color: pine,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: busy ? null : openMenu,
                          child: const Text('Gọi món'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      if (t.call == null && t.canCall && clear)
                        Expanded(child: PaymentButton(t, enabled: canEdit))
                      else
                        Expanded(
                          child: FilledButton(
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
              ),
            ),
        ],
      ),
    );
  }
}

class _LineRow extends StatelessWidget {
  const _LineRow(this.item, {this.onChange, this.onDelete, this.onReturn});
  final OrderLine item;
  final VoidCallback? onChange, onDelete, onReturn;
  @override
  Widget build(BuildContext context) {
    final l = item;
    final detail = [
      if (l.subtitle.isNotEmpty) l.subtitle,
      if (l.priority) 'Ưu tiên',
      if (l.takeaway) 'Mang đi',
      if (l.note.isNotEmpty) l.note,
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  '${qty(l.quantity)}${l.weight ? " ${l.unit}" : ""} × ${l.name}',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    decoration: l.cancelled ? TextDecoration.lineThrough : null,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                money(l.amount),
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ],
          ),
          if (detail.isNotEmpty)
            Text(detail.join(' · '), style: const TextStyle(color: quiet)),
          for (final c in l.children)
            Text(
              '   ${qty(c.quantity)} × ${c.name} · ${c.statusText}',
              style: const TextStyle(color: quiet),
            ),
          Row(
            children: [
              Expanded(
                child: Text(
                  [
                    l.waitingWeight ? 'Chờ cân' : l.statusText,
                    if (l.served > 0 && l.remaining > 0)
                      'Đã mang ${qty(l.served)}',
                    if (l.returned > 0) 'Trả ${qty(l.returned)}',
                  ].join(' · '),
                  style: TextStyle(
                    color: l.draft || l.waitingWeight
                        ? warm
                        : l.cancelled
                        ? danger
                        : jade,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              if (l.returnable > 0)
                IconButton(
                  tooltip: 'Trả món',
                  onPressed: onReturn,
                  icon: const Icon(Icons.assignment_return_outlined),
                ),
              if (l.draft) ...[
                TextButton(onPressed: onChange, child: const Text('Sửa')),
                IconButton(
                  tooltip: 'Bỏ món',
                  onPressed: onDelete,
                  icon: const Icon(Icons.delete_outline, color: danger),
                ),
              ] else if (l.canServe)
                TextButton.icon(
                  onPressed: onChange,
                  icon: const Icon(Icons.check, size: 18),
                  label: const Text('Đã mang ra'),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
