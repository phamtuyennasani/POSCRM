import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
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
  final quantities = <String, num>{};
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
    final names = ids
        .map(
          (id) => mode == TableAction.split
              ? '${qty(quantities[id]!)} × ${lines.firstWhere((l) => l.id == id).name}'
              : options[id],
        )
        .join(', ');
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
                if (ids.contains(l.id)) l.id: quantities[l.id]!,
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
    final areas = {for (final a in plan.areas) a.id: a.name};
    final tableAreas = {
      for (final t in plan.tables) t.id: areas[t.areaId] ?? '',
    };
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
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * .85,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: SheetTitle(
                  mode == TableAction.split
                      ? 'Tách món từ ${ticket.title}'
                      : mode == TableAction.move
                      ? 'Chuyển ${ticket.title} sang'
                      : '${mode.label} · ${ticket.title}',
                ),
              ),
              Flexible(
                fit: FlexFit.loose,
                child: options.isEmpty
                    ? const Padding(
                        padding: EdgeInsets.all(24),
                        child: Text('Không có lựa chọn phù hợp.'),
                      )
                    : SingleChildScrollView(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (mode == TableAction.split)
                              for (final l in lines) ...[
                                _SplitLine(
                                  l,
                                  value: quantities[l.id] ?? 0,
                                  onChanged: busy
                                      ? null
                                      : (amount) => setState(() {
                                          if (amount == 0) {
                                            quantities.remove(l.id);
                                            selection.remove(l.id);
                                          } else {
                                            quantities[l.id] = amount;
                                            selection.add(l.id);
                                          }
                                        }),
                                ),
                                const Divider(),
                              ]
                            else if (mode == TableAction.merge)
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
                            if (mode == TableAction.move ||
                                mode == TableAction.attach)
                              LayoutBuilder(
                                builder: (context, box) {
                                  final columns = box.maxWidth >= 440 ? 3 : 2;
                                  return Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      for (final entry in options.entries)
                                        SizedBox(
                                          width:
                                              (box.maxWidth -
                                                  8 * (columns - 1)) /
                                              columns,
                                          child: _TableChoice(
                                            name: entry.value,
                                            subtitle: [
                                              tableAreas[entry.key]!,
                                              if (plan.bookings[entry.key] !=
                                                  null)
                                                'Hẹn ${timeOf(plan.bookings[entry.key])}',
                                            ].where((v) => v.isNotEmpty).join(' · '),
                                            selected: selection.contains(
                                              entry.key,
                                            ),
                                            onTap: busy
                                                ? null
                                                : () => setState(() {
                                                    if (!selection.remove(
                                                      entry.key,
                                                    )) {
                                                      selection.add(entry.key);
                                                    }
                                                  }),
                                          ),
                                        ),
                                    ],
                                  );
                                },
                              ),
                          ],
                        ),
                      ),
              ),
              if (mode == TableAction.split)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      maxHeight: MediaQuery.sizeOf(context).height * .25,
                    ),
                    child: SingleChildScrollView(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Sang bàn',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              ServiceChip(
                                'Cùng bàn, hóa đơn riêng',
                                selected: destination == null,
                                onTap: busy
                                    ? null
                                    : () => setState(() => destination = null),
                              ),
                              for (final t in free.entries)
                                ServiceChip(
                                  t.value,
                                  selected: destination == t.key,
                                  onTap: busy
                                      ? null
                                      : () =>
                                            setState(() => destination = t.key),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 8, 0),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(switch (mode) {
                        TableAction.move => 'Món đã gửi bếp giữ nguyên trạng thái. Tổng tiền trước và sau bằng nhau.',
                        TableAction.attach =>
                          'Giữ bàn hiện tại, các bàn được chọn dùng chung đơn.',
                        TableAction.merge =>
                          'Chọn đơn cần gộp vào ${ticket.code}.',
                        TableAction.split =>
                          'Đơn gốc phải còn ít nhất một món.',
                      }, style: const TextStyle(color: quiet, fontSize: 12)),
                    ),
                    IconButton(
                      tooltip: 'Tải lại bàn',
                      onPressed: busy
                          ? null
                          : () => ref.invalidate(floorProvider),
                      icon: const Icon(Icons.refresh, size: 18),
                    ),
                  ],
                ),
              ),
              if (!valid && selection.isNotEmpty)
                TextButton(
                  onPressed: () => setState(() {
                    selection.clear();
                    quantities.clear();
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

class _TableChoice extends StatelessWidget {
  const _TableChoice({
    required this.name,
    required this.subtitle,
    required this.selected,
    this.onTap,
  });
  final String name, subtitle;
  final bool selected;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Semantics(
    selected: selected,
    button: true,
    child: Material(
      color: selected ? paleMint : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(13),
        side: BorderSide(color: selected ? jade : line),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                name,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                subtitle,
                style: const TextStyle(fontSize: 12, color: quiet),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _SplitLine extends StatelessWidget {
  const _SplitLine(this.item, {required this.value, this.onChanged});
  final OrderLine item;
  final num value;
  final ValueChanged<num>? onChanged;
  @override
  Widget build(BuildContext context) {
    final maximum = item.quantity - item.returned;
    final whole =
        item.weight ||
        item.service ||
        item.children.isNotEmpty ||
        maximum % 1 != 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  whole
                      ? item.weight
                            ? 'Món theo cân tách nguyên dòng'
                            : 'Tách nguyên dòng'
                      : 'Có ${qty(maximum)}',
                  style: const TextStyle(color: quiet, fontSize: 12),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Counter(
            whole ? (value == 0 ? 0 : 1) : value.toInt(),
            (amount) =>
                onChanged?.call(whole && amount != 0 ? maximum : amount),
            enabled: onChanged != null,
            min: 0,
            max: whole ? 1 : maximum.toInt(),
          ),
        ],
      ),
    );
  }
}
