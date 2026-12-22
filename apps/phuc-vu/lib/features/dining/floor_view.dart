import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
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
  const FloorView({
    super.key,
    required this.onPick,
    this.onNotices,
    this.onBookings,
    this.unread = 0,
  });
  final ValueChanged<DiningTable> onPick;
  final VoidCallback? onNotices, onBookings;
  final int unread;
  @override
  ConsumerState<FloorView> createState() => _FloorState();
}

class _FloorState extends ConsumerState<FloorView> {
  String? area;
  var filter = TableFilter.all;
  var search = '';
  bool searching = false;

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
    final wide = MediaQuery.sizeOf(context).width >= 820;
    final current = plan.areas.any((a) => a.id == area) ? area : null;
    final used = plan.tables.where((t) => t.occupied).length;
    final mine = plan.tables
        .where((t) => plan.tickets(t).any((o) => o.mine))
        .length;
    final visible = plan.tables
        .where(
          (t) =>
              (current == null || current == t.areaId) &&
              searchKey(t.name).contains(search) &&
              switch (filter) {
                TableFilter.all => true,
                TableFilter.free => !t.occupied,
                TableFilter.busy => t.occupied,
                TableFilter.mine => plan.tickets(t).any((o) => o.mine),
              },
        )
        .toList();
    final dark = !wide;
    Widget filters() => SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        spacing: 8,
        children: [
          ServiceChip(
            'Bàn của tôi · $mine',
            emphasized: true,
            selected: filter == TableFilter.mine,
            dark: dark,
            onTap: () => setState(
              () => filter = filter == TableFilter.mine
                  ? TableFilter.all
                  : TableFilter.mine,
            ),
          ),
          ServiceChip(
            'Tất cả',
            selected: current == null && filter == TableFilter.all,
            dark: dark,
            onTap: () => setState(() {
              area = null;
              filter = TableFilter.all;
            }),
          ),
          for (final a in plan.areas)
            ServiceChip(
              a.name,
              selected: current == a.id,
              dark: dark,
              onTap: () => setState(() => area = a.id),
            ),
        ],
      ),
    );
    final title = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Bàn',
          style: TextStyle(
            fontSize: wide ? 22 : 20,
            height: 1.25,
            fontWeight: FontWeight.w700,
            color: dark ? Colors.white : ink,
          ),
        ),
        const SizedBox(height: 0),
        Text(
          '$used/${plan.tables.length} bàn đang dùng · $mine bàn của bạn',
          style: TextStyle(
            color: dark ? const Color(0xFFBFD3CA) : quiet,
            fontSize: 12,
            height: 1.25,
          ),
        ),
      ],
    );
    final tools = PopupMenuButton<String>(
      tooltip: 'Tìm và lọc bàn',
      icon: Icon(
        Icons.tune_rounded,
        size: 20,
        color: dark ? Colors.white : quiet,
      ),
      onSelected: (value) {
        if (value == 'bookings') {
          widget.onBookings?.call();
          return;
        }
        if (value == 'refresh') {
          ref.invalidate(floorProvider);
          ref.invalidate(noticesProvider);
          ref.invalidate(requestsProvider);
          return;
        }
        setState(() {
          if (value == 'search') {
            searching = !searching;
            search = '';
          }
          if (value == 'free') filter = TableFilter.free;
          if (value == 'busy') filter = TableFilter.busy;
        });
      },
      itemBuilder: (_) => [
        const PopupMenuItem(value: 'search', child: Text('Tìm tên bàn')),
        const PopupMenuItem(value: 'free', child: Text('Bàn trống')),
        const PopupMenuItem(value: 'busy', child: Text('Bàn có khách')),
        if (widget.onBookings != null)
          const PopupMenuItem(value: 'bookings', child: Text('Khách đặt bàn')),
        const PopupMenuItem(value: 'refresh', child: Text('Làm mới')),
      ],
    );
    return Column(
      children: [
        Container(
          padding: EdgeInsets.fromLTRB(wide ? 20 : 16, 14, wide ? 16 : 12, 12),
          decoration: BoxDecoration(
            color: dark ? pine : Colors.white,
            border: wide ? const Border(bottom: BorderSide(color: line)) : null,
          ),
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(flex: wide ? 2 : 1, child: title),
                  if (wide) Flexible(flex: 3, child: filters()),
                  tools,
                  if (!wide)
                    IconButton(
                      tooltip: 'Mở thông báo',
                      constraints: const BoxConstraints.tightFor(
                        width: 44,
                        height: 44,
                      ),
                      style: IconButton.styleFrom(
                        backgroundColor: Colors.white.withValues(alpha: .1),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(13),
                        ),
                      ),
                      onPressed: widget.onNotices,
                      icon: Badge.count(
                        count: widget.unread,
                        isLabelVisible: widget.unread > 0,
                        backgroundColor: gold,
                        textColor: pine,
                        child: const ServiceIcon(
                          ServiceSymbol.notifications,
                          color: Colors.white,
                        ),
                      ),
                    ),
                ],
              ),
              if (!wide) ...[const SizedBox(height: 12), filters()],
              if (searching) ...[
                const SizedBox(height: 12),
                TextField(
                  autofocus: true,
                  onChanged: (s) => setState(() => search = searchKey(s)),
                  decoration: InputDecoration(
                    hintText: 'Tìm tên bàn',
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: IconButton(
                      tooltip: 'Đóng tìm bàn',
                      onPressed: () => setState(() {
                        searching = false;
                        search = '';
                      }),
                      icon: const Icon(Icons.close),
                    ),
                    isDense: true,
                  ),
                ),
              ],
              if (filter == TableFilter.free || filter == TableFilter.busy)
                Align(
                  alignment: Alignment.centerLeft,
                  child: InputChip(
                    label: Text(filter.label),
                    onDeleted: () => setState(() => filter = TableFilter.all),
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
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
                final scale = MediaQuery.textScalerOf(context).scale(12) / 12;
                final columns = (box.maxWidth / (scale > 1.3 ? 165 : 125))
                    .floor()
                    .clamp(2, 5);
                return CustomScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  slivers: [
                    if (visible.isEmpty)
                      const SliverFillRemaining(
                        hasScrollBody: false,
                        child: Center(child: Text('Không có bàn phù hợp.')),
                      )
                    else
                      SliverPadding(
                        padding: EdgeInsets.fromLTRB(
                          wide ? 20 : 12,
                          14,
                          wide ? 20 : 12,
                          16,
                        ),
                        sliver: SliverGrid.builder(
                          gridDelegate:
                              SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: columns,
                                mainAxisSpacing: 10,
                                crossAxisSpacing: 10,
                                mainAxisExtent:
                                    (wide ? 115 : 104) * scale.clamp(1, 3),
                              ),
                          itemCount: visible.length,
                          itemBuilder: (context, index) {
                            final table = visible[index];
                            return TableCard(
                              table,
                              plan,
                              active: table.orders.contains(selected),
                              onTap: () => widget.onPick(table),
                            );
                          },
                        ),
                      ),
                    if (mine > 0)
                      const SliverPadding(
                        padding: EdgeInsets.fromLTRB(16, 0, 16, 12),
                        sliver: SliverToBoxAdapter(
                          child: Row(
                            children: [
                              Icon(Icons.circle, color: gold, size: 8),
                              SizedBox(width: 6),
                              Text(
                                'Bàn bạn phụ trách',
                                style: TextStyle(fontSize: 11, color: quiet),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
          ),
        ),
      ],
    );
  }
}

class TableCard extends StatelessWidget {
  const TableCard(
    this.table,
    this.plan, {
    super.key,
    required this.onTap,
    this.active = false,
  });
  final DiningTable table;
  final FloorPlan plan;
  final VoidCallback onTap;
  final bool active;
  @override
  Widget build(BuildContext context) {
    final orders = plan.tickets(table);
    final guests = orders.fold(0, (sum, o) => sum + o.guests);
    final amount = orders.fold(0, (sum, o) => sum + o.amount);
    final draft = orders.any((o) => o.drafts > 0);
    final payment = orders.any((o) => o.provisional);
    final mine = orders.any((o) => o.mine);
    final reserved = plan.bookings[table.id];
    final merged = orders.any(
      (o) => o.tables.length > 1 && o.tables.first != table.id,
    );
    final color = payment || draft
        ? warm
        : table.occupied
        ? jade
        : reserved != null
        ? blue
        : quiet;
    final background = payment || draft
        ? peach
        : table.occupied
        ? paleMint
        : reserved != null
        ? mist
        : Colors.white;
    final borderColor = active
        ? jade
        : payment || draft
        ? amberLine
        : table.occupied
        ? greenLine
        : reserved != null
        ? const Color(0xFFA9C0E6)
        : line;
    final status = merged
        ? 'Đã gộp'
        : draft
        ? 'Chưa gửi'
        : payment
        ? 'Chờ thanh toán'
        : table.occupied
        ? 'Có khách'
        : reserved != null
        ? 'Đặt trước'
        : 'Trống';
    final opened = orders.map((o) => o.opened).whereType<DateTime>().toList()
      ..sort();
    return Material(
      color: background,
      shape: reserved != null && !table.occupied && !active
          ? DashedRoundedBorder(
              side: BorderSide(color: borderColor),
              borderRadius: BorderRadius.circular(16),
            )
          : RoundedRectangleBorder(
              side: BorderSide(color: borderColor, width: active ? 2 : 1),
              borderRadius: BorderRadius.circular(16),
            ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        key: ValueKey('table-${table.id}'),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      table.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 18,
                        height: 1.3,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (table.qr > 0)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: violet,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const ServiceIcon(ServiceSymbol.qr),
                          Text(
                            ' QR ${table.qr}',
                            style: const TextStyle(
                              fontSize: 9,
                              height: 1,
                              fontWeight: FontWeight.w700,
                              color: Colors.white,
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (mine) ...[
                    const SizedBox(width: 4),
                    const Icon(Icons.circle, size: 8, color: gold),
                  ],
                ],
              ),
              const SizedBox(height: 3),
              StatusPill(
                status,
                color: merged ? Colors.white : color,
                background: merged
                    ? pine
                    : payment || draft
                    ? const Color(0xFFFFE6AF)
                    : table.occupied
                    ? mint
                    : reserved != null
                    ? const Color(0xFFE0EAFB)
                    : const Color(0xFFF0EFEA),
              ),
              const SizedBox(height: 4),
              Text(
                merged
                    ? 'Chung đơn ${plan.tables.where((t) => t.id == orders.first.tables.first).firstOrNull?.name ?? ""}'
                    : table.occupied
                    ? '$guests khách${opened.isEmpty ? "" : " · ${elapsed(opened.first)}"}'
                    : reserved != null
                    ? 'Hẹn ${timeOf(reserved)}'
                    : 'Bấm để mở bàn',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11, height: 1.3, color: quiet),
              ),
              if (table.occupied && !merged) ...[
                const SizedBox(height: 3),
                Text(
                  money(amount).replaceAll('đ', ''),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 12,
                    height: 1.3,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
