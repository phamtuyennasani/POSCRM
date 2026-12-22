import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import 'display.dart';

Future<T?> showServiceSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool useSafeArea = true,
  bool isScrollControlled = true,
  bool? showDragHandle,
}) {
  if (MediaQuery.sizeOf(context).width >= 820) {
    return showDialog<T>(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        clipBehavior: Clip.antiAlias,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: 560,
            maxHeight: MediaQuery.sizeOf(ctx).height * .9,
          ),
          child: Padding(
            padding: const EdgeInsets.only(top: 18),
            child: builder(ctx),
          ),
        ),
      ),
    );
  }
  return showModalBottomSheet<T>(
    context: context,
    builder: builder,
    useSafeArea: useSafeArea,
    isScrollControlled: isScrollControlled,
    showDragHandle: showDragHandle,
  );
}

enum ServiceSymbol {
  tables,
  notifications,
  account,
  qr,
  qrHeader,
  qrDish,
  brand,
}

class ServiceIcon extends StatelessWidget {
  const ServiceIcon(this.symbol, {super.key, this.color});
  final ServiceSymbol symbol;
  final Color? color;
  double get size => switch (symbol) {
    ServiceSymbol.qr => 10,
    ServiceSymbol.qrHeader || ServiceSymbol.qrDish => 16,
    ServiceSymbol.brand => 18,
    _ => 22,
  };

  @override
  Widget build(BuildContext context) => SvgPicture.asset(
    'assets/icons/${symbol.name}.svg',
    width: size,
    height: size,
    colorFilter: color == null
        ? null
        : ColorFilter.mode(color!, BlendMode.srcIn),
  );
}

class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 38});
  final double size;
  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: gold,
      borderRadius: BorderRadius.circular(12),
    ),
    child: const ServiceIcon(ServiceSymbol.brand),
  );
}

class AppSurface extends StatelessWidget {
  const AppSurface({
    super.key,
    required this.child,
    this.color = Colors.white,
    this.borderColor = line,
    this.padding = const EdgeInsets.all(14),
    this.radius = 16,
    this.dashed = false,
  });
  final Widget child;
  final Color color, borderColor;
  final EdgeInsetsGeometry padding;
  final double radius;
  final bool dashed;
  @override
  Widget build(BuildContext context) => Material(
    color: color,
    shape: dashed
        ? DashedRoundedBorder(
            side: BorderSide(color: borderColor),
            borderRadius: BorderRadius.circular(radius),
          )
        : RoundedRectangleBorder(
            side: BorderSide(color: borderColor),
            borderRadius: BorderRadius.circular(radius),
          ),
    child: Padding(padding: padding, child: child),
  );
}

class DashedRoundedBorder extends RoundedRectangleBorder {
  const DashedRoundedBorder({super.side, super.borderRadius});

  @override
  DashedRoundedBorder copyWith({
    BorderSide? side,
    BorderRadiusGeometry? borderRadius,
  }) => DashedRoundedBorder(
    side: side ?? this.side,
    borderRadius: borderRadius ?? this.borderRadius,
  );

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {
    if (side.style == BorderStyle.none || side.width == 0) return;
    final path = Path()
      ..addRRect(
        borderRadius
            .resolve(textDirection)
            .toRRect(rect.deflate(side.width / 2)),
      );
    final paint = side.toPaint();
    for (final metric in path.computeMetrics()) {
      for (var offset = 0.0; offset < metric.length; offset += 8) {
        canvas.drawPath(metric.extractPath(offset, offset + 4), paint);
      }
    }
  }
}

class StatusPill extends StatelessWidget {
  const StatusPill(
    this.label, {
    super.key,
    this.color = jade,
    this.background = mint,
  });
  final String label;
  final Color color, background;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        fontSize: 10,
        height: 1.3,
        color: color,
        fontWeight: FontWeight.w700,
      ),
    ),
  );
}

class ServiceChip extends StatelessWidget {
  const ServiceChip(
    this.label, {
    super.key,
    required this.selected,
    required this.onTap,
    this.dark = false,
    this.emphasized = false,
  });
  final String label;
  final bool selected, dark, emphasized;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Semantics(
    selected: selected,
    button: true,
    child: Material(
      color: selected
          ? pine
          : emphasized
          ? (dark ? Colors.white.withValues(alpha: .12) : peach)
          : Colors.white,
      shape: StadiumBorder(
        side: BorderSide(
          color: selected || emphasized && dark
              ? Colors.transparent
              : emphasized
              ? amberLine
              : line,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 13,
              height: 1.3,
              fontWeight: FontWeight.w600,
              color: selected || emphasized && dark ? Colors.white : ink,
            ),
          ),
        ),
      ),
    ),
  );
}

class SheetTitle extends StatelessWidget {
  const SheetTitle(this.title, {super.key, this.subtitle});
  final String title;
  final String? subtitle;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (subtitle != null)
                Text(
                  subtitle!,
                  style: const TextStyle(fontSize: 13, color: quiet),
                ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        IconButton(
          tooltip: 'Đóng',
          style: IconButton.styleFrom(
            backgroundColor: paper,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(13),
            ),
          ),
          onPressed: () => Navigator.pop(context),
          icon: const Icon(Icons.close, size: 18),
        ),
      ],
    ),
  );
}

class ServiceNavigation extends StatelessWidget {
  const ServiceNavigation({
    super.key,
    required this.index,
    required this.onSelect,
    this.count = 0,
    this.rail = false,
    this.name = '',
  });
  final int index, count;
  final bool rail;
  final String name;
  final ValueChanged<int>? onSelect;

  Widget _destination(int value, String label, ServiceSymbol symbol) {
    final active = index == value;
    final color = rail
        ? (active ? Colors.white : const Color(0xFFBFD3CA))
        : (active ? jade : quiet);
    return Semantics(
      selected: active,
      button: true,
      child: Tooltip(
        key: ValueKey('nav-$value'),
        message: label,
        child: Material(
          color: rail && active
              ? Colors.white.withValues(alpha: .14)
              : Colors.transparent,
          borderRadius: BorderRadius.circular(13),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onSelect == null ? null : () => onSelect!(value),
            child: Container(
              width: rail ? 68 : null,
              padding: EdgeInsets.symmetric(vertical: rail ? 12 : 8),
              decoration: rail
                  ? null
                  : BoxDecoration(
                      border: Border(
                        top: BorderSide(
                          color: active ? jade : Colors.transparent,
                          width: 3,
                        ),
                      ),
                    ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Badge.count(
                    count: count,
                    isLabelVisible: value == 1 && count > 0,
                    backgroundColor: rail ? gold : danger,
                    textColor: rail ? pine : Colors.white,
                    child: ServiceIcon(symbol, color: color),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    rail && value == 2 ? 'Tôi' : label,
                    style: TextStyle(
                      fontSize: rail ? 11 : 12,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      color: color,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final items = [
      _destination(0, 'Bàn', ServiceSymbol.tables),
      _destination(1, 'Thông báo', ServiceSymbol.notifications),
      _destination(2, 'Tài khoản', ServiceSymbol.account),
    ];
    if (rail) {
      return ColoredBox(
        color: pine,
        child: SafeArea(
          right: false,
          child: SizedBox(
            width: 84,
            child: Column(
              children: [
                const SizedBox(height: 14),
                const BrandMark(size: 40),
                const SizedBox(height: 18),
                ...items,
                const Spacer(),
                Tooltip(
                  message: 'Mở tài khoản',
                  child: InkWell(
                    borderRadius: BorderRadius.circular(24),
                    onTap: onSelect == null ? null : () => onSelect!(2),
                    child: CircleAvatar(
                      backgroundColor: gold,
                      foregroundColor: pine,
                      child: Text(
                        name.isEmpty
                            ? 'P'
                            : name.characters.first.toUpperCase(),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
              ],
            ),
          ),
        ),
      );
    }
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: line)),
      ),
      child: SafeArea(
        top: false,
        child: Row(children: [for (final item in items) Expanded(child: item)]),
      ),
    );
  }
}
