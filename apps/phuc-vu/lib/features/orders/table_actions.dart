import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../dining/actions.dart';
import '../dining/models.dart';
import '../dining/providers.dart';
import 'order.dart';

enum TableAction {
  move('Chuyển bàn', Icons.swap_horiz),
  attach('Ghép bàn trống', Icons.add_box_outlined),
  merge('Ghép đơn', Icons.call_merge),
  split('Tách đơn', Icons.call_split);

  const TableAction(this.label, this.icon);
  final String label;
  final IconData icon;
}

class TableSheet extends ConsumerStatefulWidget {
  const TableSheet(this.ticket, this.mode, {super.key});
  final Ticket ticket;
  final TableAction mode;
  @override
  ConsumerState<TableSheet> createState() => _TableSheetState();
}

class _TableSheetState extends ConsumerState<TableSheet> {
  final selection = <String>{};
  String? destination;
  Ticket get ticket => widget.ticket;
  TableAction get mode => widget.mode;
  List<OrderLine> get lines => ticket.lines
      .where(
        (l) =>
            !l.cancelled &&
            l.quantity > l.returned &&
            !l.waitingWeight &&
            l.status != 'PENDING_CONFIRM',
      )
      .toList();

  Future<void> apply(
    Map<String, String> options,
    Map<String, String> tables,
  ) async {
    final ids = selection.toList();
    final names = ids.map((id) => options[id]).join(', ');
    final target = destination;
    final message = switch (mode) {
      TableAction.move =>
        'Chuyển toàn bộ đơn ${ticket.code} sang $names và trả lại bàn cũ?',
      TableAction.attach =>
        'Ghép $names vào ${ticket.title} và dùng chung đơn ${ticket.code}?',
      TableAction.merge =>
        'Gộp $names vào đơn ${ticket.code}? Các đơn nguồn sẽ đóng, các bàn vẫn được giữ.',
      TableAction.split =>
        'Tách $names sang đơn mới tại ${tables[target] ?? ticket.title}?',
    };
    if (!await confirm(context, mode.label, message, 'Xác nhận') || !mounted) {
      return;
    }
    String? next;
    final ok = await perform(
      context,
      ref,
      (repo) async {
        switch (mode) {
          case TableAction.move:
          case TableAction.attach:
            await repo.move(
              ticket,
              ids,
              keepCurrent: mode == TableAction.attach,
            );
          case TableAction.merge:
            await repo.merge(ticket, ids);
          case TableAction.split:
            next = await repo.split(ticket, {
              for (final l in lines)
                if (ids.contains(l.id)) l.id: l.quantity - l.returned,
            }, tableId: target);
        }
      },
      orderId: ticket.id,
      success: 'Đã cập nhật ${ticket.code}.',
    );
    if (!mounted) return;
    if (ok && next != null) ref.read(selectedProvider.notifier).select(next);
    // Không tiếp tục sử dụng ảnh chụp đơn cũ sau khi quầy báo xung đột.
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final floor = ref.watch(floorProvider);
    final busy = ref.watch(writingProvider);
    final plan = floor.value;
    if (plan == null || floor.hasError) {
      return floor.hasError
          ? RetryView(floor.error, () => ref.invalidate(floorProvider))
          : const Center(child: CircularProgressIndicator());
    }
    final free = {
      for (final t in plan.tables)
        if (!t.occupied) t.id: t.name,
    };
    final names = {for (final t in plan.tables) t.id: t.name};
    String title(OpenOrder o) => [
      o.tables.map((id) => names[id]).join(' + '),
      o.code,
      money(o.amount),
    ].join(' · ');
    final options = switch (mode) {
      TableAction.split => {
        for (final l in lines)
          l.id:
              '${qty(l.quantity - l.returned)} × ${l.name}${l.subtitle.isEmpty ? "" : " · ${l.subtitle}"}',
      },
      TableAction.merge => {
        for (final o in plan.orders.values)
          if (o.id != ticket.id && o.tables.isNotEmpty) o.id: title(o),
      },
      _ => free,
    };
    final valid =
        selection.isNotEmpty &&
        selection.every(options.containsKey) &&
        (destination == null || free.containsKey(destination));
    return PopScope(
      canPop: !busy,
      child: SafeArea(
        child: FractionallySizedBox(
          heightFactor: 0.8,
          child: Column(
            children: [
              ListTile(
                title: Text(
                  '${mode.label} · ${ticket.title}',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                subtitle: Text(switch (mode) {
                  TableAction.merge => 'Chọn đơn cần gộp vào ${ticket.code}.',
                  TableAction.split =>
                    'Chọn các dòng món cần chuyển sang đơn mới.',
                  TableAction.attach =>
                    'Giữ bàn hiện tại và chọn thêm bàn trống.',
                  TableAction.move =>
                    'Chọn một hoặc nhiều bàn trống để chuyển tới.',
                }),
                trailing: IconButton(
                  onPressed: busy ? null : () => ref.invalidate(floorProvider),
                  icon: const Icon(Icons.refresh),
                ),
              ),
              const Divider(),
              Expanded(
                child: options.isEmpty
                    ? const Center(child: Text('Không có lựa chọn phù hợp.'))
                    : ListView(
                        children: [
                          for (final entry in options.entries)
                            CheckboxListTile(
                              value: selection.contains(entry.key),
                              title: Text(entry.value),
                              subtitle: plan.bookings[entry.key] == null
                                  ? null
                                  : Text(
                                      'Có lịch hẹn lúc ${timeOf(plan.bookings[entry.key])}',
                                      style: const TextStyle(color: warm),
                                    ),
                              onChanged: busy
                                  ? null
                                  : (v) => setState(() {
                                      if (v == true) {
                                        selection.add(entry.key);
                                      } else {
                                        selection.remove(entry.key);
                                      }
                                    }),
                            ),
                        ],
                      ),
              ),
              if (mode == TableAction.split)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: DropdownButtonFormField<String>(
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Nơi nhận đơn mới',
                    ),
                    initialValue: destination ?? '',
                    items: [
                      const DropdownMenuItem(
                        value: '',
                        child: Text('Cùng bàn, hóa đơn riêng'),
                      ),
                      for (final t in free.entries)
                        DropdownMenuItem(value: t.key, child: Text(t.value)),
                      if (destination != null && !free.containsKey(destination))
                        DropdownMenuItem(
                          value: destination,
                          child: const Text('Bàn đã có khách, chọn lại'),
                        ),
                    ],
                    onChanged: busy
                        ? null
                        : (v) =>
                              setState(() => destination = v == '' ? null : v),
                  ),
                ),
              if (!valid && selection.isNotEmpty)
                TextButton(
                  onPressed: () => setState(() {
                    selection.clear();
                    destination = null;
                  }),
                  child: const Text('Dữ liệu vừa thay đổi. Chọn lại'),
                ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: busy || floor.isLoading || !valid
                        ? null
                        : () => apply(options, free),
                    child: Text('${mode.label} (${selection.length})'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
