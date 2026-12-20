import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';

import 'network/json.dart';

const pine = Color(0xFF07594B);
const jade = Color(0xFF00755E);
const ink = Color(0xFF142D29);
const quiet = Color(0xFF516962);
const paper = Color(0xFFF4F7F6);
const mint = Color(0xFFDCF3EA);
const line = Color(0xFFD9E4DF);
const warm = Color(0xFF935010);
const peach = Color(0xFFFFEED7);
const danger = Color(0xFFAC3028);
final _money = NumberFormat.decimalPattern('vi_VN');
final _units = NumberFormat('#,##0.###', 'vi_VN');
String money(num value) => '${_money.format(value)}đ';
String qty(num value) => _units.format(value);
String timeOf(DateTime? date) =>
    date == null ? '' : DateFormat('HH:mm').format(date);

ThemeData get appTheme {
  final scheme = ColorScheme.fromSeed(
    seedColor: jade,
    primary: jade,
    surface: Colors.white,
    onSurface: ink,
    secondary: pine,
    error: danger,
  );
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: paper,
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      foregroundColor: ink,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 21,
        color: ink,
        fontWeight: FontWeight.w700,
      ),
    ),
    dividerTheme: const DividerThemeData(color: line, space: 1, thickness: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(vertical: 15, horizontal: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(13)),
      enabledBorder: OutlineInputBorder(
        borderSide: const BorderSide(color: line),
        borderRadius: BorderRadius.circular(13),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 50),
        shape: shape,
        textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(44, 46),
        shape: shape,
        side: const BorderSide(color: line),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: mint,
      showCheckmark: false,
      side: const BorderSide(color: line),
      shape: const StadiumBorder(),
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
  });
  final int value, min, max;
  final ValueChanged<int> change;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      IconButton(
        tooltip: 'Giảm',
        onPressed: value <= min ? null : () => change(value - 1),
        icon: const Icon(Icons.remove_circle_outline),
      ),
      Text(
        '$value',
        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17),
      ),
      IconButton(
        tooltip: 'Tăng',
        onPressed: value >= max ? null : () => change(value + 1),
        icon: const Icon(Icons.add_circle_outline, color: jade),
      ),
    ],
  );
}
