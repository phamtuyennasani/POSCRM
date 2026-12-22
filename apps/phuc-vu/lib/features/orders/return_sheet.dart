import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import 'order.dart';

typedef ReturnSelection = ({int quantity, String reason, bool restock});

class ReturnSheet extends StatefulWidget {
  const ReturnSheet(this.item, {super.key});
  final OrderLine item;
  @override
  State<ReturnSheet> createState() => _ReturnSheetState();
}

class _ReturnSheetState extends State<ReturnSheet> {
  int quantity = 1;
  String reason = '';
  bool? restock;
  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          18,
          14,
          18,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            const SheetTitle('Kiểm đồ trả lại'),
            Text(
              item.name,
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
            ),
            Row(
              children: [
                Expanded(
                  child: Text('Trả tối đa ${item.returnable} ${item.unit}'),
                ),
                Counter(
                  quantity,
                  (n) => setState(() => quantity = n),
                  max: item.returnable,
                ),
              ],
            ),
            const SizedBox(height: 10),
            const AppSurface(
              color: peach,
              borderColor: amberLine,
              padding: EdgeInsets.all(12),
              child: Text(
                'Kiểm tra số lượng và tình trạng món khách trả trước khi xác nhận.',
                style: TextStyle(fontSize: 13, color: warm),
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              decoration: const InputDecoration(labelText: 'Lý do trả món'),
              onChanged: (v) => reason = v,
              maxLength: 255,
            ),
            RadioGroup<bool>(
              groupValue: restock,
              onChanged: (v) => setState(() => restock = v),
              child: const Column(
                children: [
                  RadioListTile<bool>(
                    value: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text('Nhập lại kho'),
                    subtitle: Text('Sản phẩm còn nguyên, có thể bán lại.'),
                  ),
                  RadioListTile<bool>(
                    value: false,
                    contentPadding: EdgeInsets.zero,
                    title: Text('Ghi nhận hao hụt'),
                    subtitle: Text('Món đã chế biến hoặc không thể bán lại.'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: restock == null
                  ? null
                  : () => Navigator.pop(context, (
                      quantity: quantity,
                      reason: reason,
                      restock: restock!,
                    )),
              child: Text('Xác nhận trả $quantity ${item.unit}'),
            ),
          ],
        ),
      ),
    );
  }
}
