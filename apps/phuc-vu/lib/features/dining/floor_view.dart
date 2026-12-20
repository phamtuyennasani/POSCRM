import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../menu/catalog.dart';
import 'models.dart';
import 'providers.dart';

enum TableFilter {
  all('Tất cả'),
  mine('Bàn của tôi'),
  free('Trống'),
  busy('Có khách');

  const TableFilter(this.label);
  final String label;
}

class FloorView extends ConsumerStatefulWidget {
  const FloorView({super.key, required this.onPick});
  final ValueChanged<DiningTable> onPick;
  @override
  ConsumerState<FloorView> createState() => _FloorState();
}

class _FloorState extends ConsumerState<FloorView> {
  String? area;
  var filter = TableFilter.all;
  var search = '';
  @override
  Widget build(BuildContext context) {
    final resource = ref.watch(floorProvider);
    final selected = ref.watch(selectedProvider);
    final plan = resource.value;
    if (plan == null) {
      if (resource.hasError) {
        return RetryView(resource.error, () => ref.invalidate(floorProvider));
      }
      return const Center(child: CircularProgressIndicator());
    }
    final current = plan.areas.any((a) => a.id == area) ? area : null;
    final section = plan.tables
        .where((t) => current == null || current == t.areaId)
        .toList();
    final busy = section.where((t) => t.occupied).length;
    final visible = section
        .where(
          (t) =>
              searchKey(t.name).contains(search) &&
              switch (filter) {
                TableFilter.all => true,
                TableFilter.free => !t.occupied,
                TableFilter.busy => t.occupied,
                TableFilter.mine => plan.tickets(t).any((o) => o.mine),
              },
        )
        .toList();
    return RefreshIndicator(
      onRefresh: () async {
        try {
          ref.invalidate(floorProvider);
          await ref.read(floorProvider.future);
        } catch (_) {
          /* RetryView */
        }
      },
      child: LayoutBuilder(
        builder: (context, box) {
          final columns = (box.maxWidth / 169).floor().clamp(2, 5);
          final tall = MediaQuery.textScalerOf(context).scale(14) > 17;
          return CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
                sliver: SliverList.list(
                  children: [
                    TextField(
                      onChanged: (s) => setState(() => search = searchKey(s)),
                      decoration: const InputDecoration(
                        hintText: 'Tìm tên bàn',
                        prefixIcon: Icon(Icons.search),
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        spacing: 8,
                        children: [
                          ChoiceChip(
                            label: const Text('Tất cả khu'),
                            selected: current == null,
                            onSelected: (_) => setState(() => area = null),
                          ),
                          for (final a in plan.areas)
                            ChoiceChip(
                              label: Text(a.name),
                              selected: current == a.id,
                              onSelected: (_) => setState(() => area = a.id),
                            ),
                        ],
                      ),
                    ),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        spacing: 18,
                        children: [
                          for (final f in TableFilter.values)
                            InkWell(
                              onTap: () => setState(() => filter = f),
                              child: Container(
                                alignment: Alignment.center,
                                height: 44,
                                decoration: BoxDecoration(
                                  border: Border(
                                    bottom: BorderSide(
                                      color: filter == f
                                          ? jade
                                          : Colors.transparent,
                                      width: 2,
                                    ),
                                  ),
                                ),
                                child: Text(
                                  f.label,
                                  style: TextStyle(
                                    fontWeight: filter == f
                                        ? FontWeight.bold
                                        : FontWeight.w500,
                                    color: filter == f ? jade : quiet,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 13),
                    Text(
                      '${section.length - busy} bàn trống  ·  $busy bàn có khách',
                      style: const TextStyle(fontSize: 13, color: quiet),
                    ),
                  ],
                ),
              ),
              if (visible.isEmpty)
                const SliverFillRemaining(
                  hasScrollBody: false,
                  child: Center(child: Text('Không có bàn phù hợp.')),
                )
              else
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 20),
                  sliver: SliverGrid.builder(
                    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: columns,
                      mainAxisSpacing: 10,
                      crossAxisSpacing: 10,
                      mainAxisExtent: tall ? 190 : 144,
                    ),
                    itemCount: visible.length,
                    itemBuilder: (context, index) {
                      final t = visible[index], orders = plan.tickets(t);
                      final guests = orders.fold(0, (s, o) => s + o.guests);
                      final amount = orders.fold(0, (s, o) => s + o.amount);
                      final draft = orders.any((o) => o.drafts > 0),
                          reserved = plan.bookings[t.id];
                      final active = t.orders.contains(selected);
                      final color = draft
                          ? warm
                          : t.occupied
                          ? pine
                          : quiet;
                      final status = t.qr > 0
                          ? 'QR · ${t.qr} món'
                          : t.orders.length > 1
                          ? '${t.orders.length} đơn'
                          : draft
                          ? 'Chưa gửi'
                          : orders.any((o) => o.provisional)
                          ? 'Tạm tính'
                          : t.occupied
                          ? 'Có khách'
                          : reserved != null
                          ? 'Hẹn ${timeOf(reserved)}'
                          : 'Trống';
                      return Material(
                        color: active ? mint : Colors.white,
                        shape: RoundedRectangleBorder(
                          side: BorderSide(
                            color: active ? jade : line,
                            width: active ? 2 : 1,
                          ),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: InkWell(
                          key: ValueKey('table-${t.id}'),
                          onTap: () => widget.onPick(t),
                          child: Padding(
                            padding: const EdgeInsets.all(13),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        t.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 18,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ),
                                    Icon(
                                      t.occupied
                                          ? Icons.people_alt_outlined
                                          : Icons.table_restaurant_outlined,
                                      color: color,
                                      size: 19,
                                    ),
                                  ],
                                ),
                                Text(
                                  status,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: color,
                                    fontWeight: FontWeight.w600,
                                    fontSize: 13,
                                  ),
                                ),
                                Text(
                                  t.occupied
                                      ? '$guests khách'
                                      : '${t.seats} chỗ',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: quiet,
                                    fontSize: 13,
                                  ),
                                ),
                                FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(
                                    t.occupied ? money(amount) : 'Mở bàn  ＋',
                                    style: TextStyle(
                                      color: t.occupied ? ink : jade,
                                      fontWeight: FontWeight.w700,
                                      fontSize: t.occupied ? 16 : 14,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
