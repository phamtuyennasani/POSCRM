import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';

import 'network/json.dart';

// Figma · Phục vụ: dùng chung trên điện thoại và tablet.
const pine = Color(0xFF0C3B2D);
const jade = Color(0xFF0B6B4E);
const ink = Color(0xFF15201B);
const quiet = Color(0xFF4F5B55);
const paper = Color(0xFFF6F5F1);
const mint = Color(0xFFD7EDE3);
const paleMint = Color(0xFFF0F8F3);
const greenLine = Color(0xFFBCDCCB);
const line = Color(0xFFE2DED4);
const gold = Color(0xFFD4B06A);
const warm = Color(0xFF7A4A00);
const peach = Color(0xFFFFF7E8);
const amberLine = Color(0xFFEFC57A);
const danger = Color(0xFFB42318);
const violet = Color(0xFF5D4094);
const lavender = Color(0xFFF5F0FC);
const blue = Color(0xFF2B5BA8);
const mist = Color(0xFFF4F7FC);
final _money = NumberFormat.decimalPattern('vi_VN');
final _units = NumberFormat('#,##0.###', 'vi_VN');
String money(num value) => '${_money.format(value)}đ';
String qty(num value) => _units.format(value);
String timeOf(DateTime? date) =>
    date == null ? '' : DateFormat('HH:mm').format(date);
String elapsed(DateTime? date) {
  if (date == null) return '';
  final minutes = DateTime.now().difference(date).inMinutes.clamp(0, 99999);
  return minutes < 60
      ? '$minutes′'
      : '${minutes ~/ 60}g${(minutes % 60).toString().padLeft(2, '0')}′';
}

ThemeData get appTheme {
  final scheme = ColorScheme.fromSeed(
    seedColor: jade,
    primary: jade,
    surface: Colors.white,
    onSurface: ink,
    secondary: pine,
    error: danger,
    outline: line,
    onPrimary: Colors.white,
  );
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  return ThemeData(
    fontFamily: 'Be Vietnam Pro',
    colorScheme: scheme,
    scaffoldBackgroundColor: paper,
    textTheme: const TextTheme(
      bodyLarge: TextStyle(fontSize: 15, color: ink, height: 1.4),
      bodyMedium: TextStyle(fontSize: 14, color: ink, height: 1.4),
      bodySmall: TextStyle(fontSize: 12, color: quiet, height: 1.4),
      titleLarge: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w700,
        color: ink,
      ),
      titleMedium: TextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w700,
        color: ink,
      ),
      titleSmall: TextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        color: ink,
      ),
      labelLarge: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: pine,
      surfaceTintColor: Colors.transparent,
      foregroundColor: Colors.white,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      toolbarHeight: 68,
      titleTextStyle: TextStyle(
        fontFamily: 'Be Vietnam Pro',
        fontSize: 18,
        color: Colors.white,
        fontWeight: FontWeight.w700,
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: Color(0xFFD8D4CA),
      dragHandleSize: Size(44, 5),
      constraints: BoxConstraints(maxWidth: 560),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: line),
      ),
    ),
    dividerTheme: const DividerThemeData(color: line, space: 1, thickness: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      hintStyle: const TextStyle(color: quiet, fontSize: 14),
      contentPadding: const EdgeInsets.symmetric(vertical: 13, horizontal: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      enabledBorder: OutlineInputBorder(
        borderSide: const BorderSide(color: line),
        borderRadius: BorderRadius.circular(12),
      ),
      focusedBorder: OutlineInputBorder(
        borderSide: const BorderSide(color: jade, width: 1.5),
        borderRadius: BorderRadius.circular(12),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 50),
        backgroundColor: jade,
        foregroundColor: Colors.white,
        shape: shape,
        textStyle: const TextStyle(
          fontFamily: 'Be Vietnam Pro',
          fontSize: 15,
          fontWeight: FontWeight.w700,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(44, 46),
        foregroundColor: ink,
        backgroundColor: Colors.white,
        textStyle: const TextStyle(
          fontFamily: 'Be Vietnam Pro',
          fontSize: 14,
          fontWeight: FontWeight.w700,
        ),
        shape: shape,
        side: const BorderSide(color: line),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: pine,
      showCheckmark: false,
      labelStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
      side: const BorderSide(color: line),
      shape: const StadiumBorder(),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      trackColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected)
            ? jade
            : const Color(0xFFD0CBBF),
      ),
    ),
    checkboxTheme: CheckboxThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
      side: const BorderSide(color: Color(0xFFD0CBBF), width: 2),
    ),
    snackBarTheme: const SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: ink,
    ),
  );
}

void tell(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        margin: const EdgeInsets.fromLTRB(12, 0, 12, 90),
        duration: const Duration(seconds: 3),
        content: Text(message, maxLines: 4, overflow: TextOverflow.ellipsis),
      ),
    );
}

Future<bool> confirm(
  BuildContext context,
  String title,
  String body,
  String action,
) async =>
    await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Quay lại'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(action),
          ),
        ],
      ),
    ) ??
    false;

class RetryView extends StatelessWidget {
  const RetryView(this.error, this.retry, {super.key});
  final Object? error;
  final VoidCallback retry;
  @override
  Widget build(BuildContext context) => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(22),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.wifi_off_rounded, color: quiet, size: 32),
          const SizedBox(height: 12),
          Text(userMessage(error), textAlign: TextAlign.center),
          const SizedBox(height: 14),
          OutlinedButton.icon(
            onPressed: retry,
            icon: const Icon(Icons.refresh),
            label: const Text('Thử lại'),
          ),
        ],
      ),
    ),
  );
}

class Counter extends StatelessWidget {
  const Counter(
    this.value,
    this.change, {
    super.key,
    this.min = 1,
    this.max = 99,
    this.enabled = true,
  });
  final int value, min, max;
  final bool enabled;
  final ValueChanged<int> change;
  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      border: Border.all(color: line),
      borderRadius: BorderRadius.circular(14),
      color: Colors.white,
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconButton(
          tooltip: 'Giảm',
          onPressed: !enabled || value <= min ? null : () => change(value - 1),
          icon: const Icon(Icons.remove, size: 19),
        ),
        Text(
          '$value',
          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17),
        ),
        IconButton(
          tooltip: 'Tăng',
          onPressed: !enabled || value >= max ? null : () => change(value + 1),
          icon: Icon(
            Icons.add,
            color: enabled && value < max ? jade : null,
            size: 19,
          ),
        ),
      ],
    ),
  );
}
