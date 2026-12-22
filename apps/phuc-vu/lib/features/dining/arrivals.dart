import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import '../menu/catalog.dart';
import 'actions.dart';
import 'dining_repository.dart';
import 'models.dart';
import 'providers.dart';

class Arrivals extends ConsumerStatefulWidget {
  const Arrivals({super.key});
  @override
  ConsumerState<Arrivals> createState() => _ArrivalsState();
}

Future<String?> receiveReservation(
  BuildContext context,
  WidgetRef ref,
  Reservation b,
  FloorPlan floor,
) async {
  final available = floor.tables
      .where((t) => !t.occupied && (b.tableId.isEmpty || b.tableId == t.id))
      .toList();
  String? table = b.tableId.isEmpty || available.isEmpty ? null : b.tableId;
  bool again = false;
  final ok = await showServiceSheet<bool>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, update) => SafeArea(
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(
            16,
            0,
            16,
            16 + MediaQuery.viewInsetsOf(ctx).bottom,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              SheetTitle(
                'Nhận bàn đặt trước${b.table.isEmpty ? "" : " · ${b.table}"}',
              ),
              _BookingDetail('Khách', b.name, strong: true),
              _BookingDetail(
                'Giờ',
                '${DateFormat('dd/MM · HH:mm').format(b.start)} – ${timeOf(b.end)} · ${b.guests} khách',
              ),
              _BookingDetail(
                'Tiền cọc',
                b.deposit == 0 ? 'Chưa cọc' : 'Đã cọc ${money(b.deposit)}',
              ),
              if (b.note.isNotEmpty)
                _BookingDetail('Ghi chú', b.note, color: warm),
              if (available.isEmpty)
                AppSurface(
                  color: peach,
                  borderColor: amberLine,
                  child: Text(
                    b.table.isEmpty
                        ? 'Chưa có bàn trống.'
                        : '${b.table} chưa trống. Liên hệ thu ngân để đổi bàn.',
                    style: const TextStyle(color: warm),
                  ),
                ),
              if (available.isNotEmpty && b.table.isEmpty)
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Chọn bàn trống',
                  ),
                  items: [
                    for (final t in available)
                      DropdownMenuItem(
                        value: t.id,
                        child: Text('${t.name} · ${t.seats} chỗ'),
                      ),
                  ],
                  onChanged: (v) => update(() => table = v),
                ),
              if (b.items.isNotEmpty) ...[
                const SizedBox(height: 12),
                AppSurface(
                  color: paper,
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'Món đặt trước · vào đơn khi nhận bàn',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                      const SizedBox(height: 8),
                      for (final item in b.items)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 3),
                          child: Text(
                            item,
                            style: const TextStyle(fontSize: 14),
                          ),
                        ),
                    ],
                  ),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Khách muốn chọn lại món'),
                  value: again,
                  onChanged: (v) => update(() => again = v ?? false),
                ),
                Text(
                  again ? 'Món đã đặt sẽ được lưu trong ghi chú.' : 'Món sẽ vào đơn nháp để hỏi lại khách trước khi gửi bếp.',
                  style: const TextStyle(fontSize: 13, color: quiet),
                ),
              ],
              const SizedBox(height: 16),
              const Text(
                'Chỉ nhận bàn khi khách đã tới. Hỏi lại khách trước khi gửi món đặt trước vào bếp.',
                style: TextStyle(fontSize: 12, color: quiet),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: table == null
                    ? null
                    : () => Navigator.pop(ctx, true),
                child: const Text('Khách đã tới · nhận bàn'),
              ),
            ],
          ),
        ),
      ),
    ),
  );
  if (ok != true || table == null || !context.mounted) return null;
  String? order;
  final success = await perform(context, ref, (repo) async {
    order = await repo.arrive(b, table!, chooseAgain: again);
  });
  if (!context.mounted) return null;
  ref.invalidate(bookingsProvider);
  return success ? order : null;
}

class _ArrivalsState extends ConsumerState<Arrivals> {
  String query = '';

  @override
  Widget build(BuildContext context) {
    final list = ref.watch(bookingsProvider), floor = ref.watch(floorProvider);
    final busy = ref.watch(writingProvider);
    void reload() {
      ref.invalidate(bookingsProvider);
      ref.invalidate(floorProvider);
    }

    final rows = (list.value ?? const <Reservation>[])
        .where(
          (b) => searchKey(
            '${b.name} ${b.table} ${DateFormat("dd/MM").format(b.start)}',
          ).contains(searchKey(query)),
        )
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Khách đặt bàn'),
        actions: [
          IconButton(
            tooltip: 'Làm mới',
            icon: const Icon(Icons.refresh),
            onPressed: reload,
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 700),
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: TextField(
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      hintText: 'Tên khách, bàn hoặc ngày',
                    ),
                    onChanged: (s) => setState(() => query = s),
                  ),
                ),
                if (busy || list.isLoading || floor.isLoading)
                  const LinearProgressIndicator(minHeight: 2),
                Expanded(
                  child: list.hasError || floor.hasError
                      ? RetryView(list.error ?? floor.error!, reload)
                      : rows.isEmpty
                      ? Center(
                          child: Text(
                            list.isLoading
                                ? 'Đang tải lịch hẹn…'
                                : 'Không có lịch hẹn phù hợp',
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: () async {
                            reload();
                            await ref.read(bookingsProvider.future);
                          },
                          child: ListView.builder(
                            physics: const AlwaysScrollableScrollPhysics(),
                            itemCount: rows.length,
                            itemBuilder: (_, i) {
                              final b = rows[i];
                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  if (i == 0 ||
                                      !DateUtils.isSameDay(
                                        rows[i - 1].start,
                                        b.start,
                                      ))
                                    Padding(
                                      padding: const EdgeInsets.fromLTRB(
                                        16,
                                        14,
                                        16,
                                        8,
                                      ),
                                      child: Text(
                                        DateFormat('dd/MM/yyyy')
                                            .format(b.start),
                                        style: const TextStyle(
                                          color: pine,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ListTile(
                                    tileColor: Colors.white,
                                    leading: Text(
                                      timeOf(b.start),
                                      style: const TextStyle(
                                        color: pine,
                                        fontWeight: FontWeight.bold,
                                        fontSize: 16,
                                      ),
                                    ),
                                    title: Text(
                                      b.name,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    subtitle: Text(
                                      [
                                        '${b.table.isEmpty ? "Chờ xếp bàn" : b.table} · ${b.guests} khách',
                                        if (b.deposit > 0)
                                          'Cọc ${money(b.deposit)}',
                                        if (b.items.isNotEmpty)
                                          '${b.items.length} món đặt trước',
                                      ].join(' · '),
                                    ),
                                    trailing: const Icon(Icons.chevron_right),
                                    onTap:
                                        busy ||
                                            floor.value == null ||
                                            list.isLoading
                                        ? null
                                        : () async {
                                            final order =
                                                await receiveReservation(
                                                  context,
                                                  ref,
                                                  b,
                                                  floor.value!,
                                                );
                                            if (context.mounted &&
                                                order != null) {
                                              Navigator.pop(context, order);
                                            }
                                          },
                                  ),
                                  const Divider(),
                                ],
                              );
                            },
                          ),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _BookingDetail extends StatelessWidget {
  const _BookingDetail(
    this.label,
    this.value, {
    this.strong = false,
    this.color = ink,
  });
  final String label, value;
  final bool strong;
  final Color color;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 102,
          child: Text(
            label,
            style: const TextStyle(fontSize: 14, color: quiet),
          ),
        ),
        Expanded(
          child: Text(
            value,
            style: TextStyle(
              fontSize: 14,
              color: color,
              fontWeight: strong ? FontWeight.w700 : FontWeight.w400,
            ),
          ),
        ),
      ],
    ),
  );
}
