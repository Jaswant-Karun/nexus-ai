import 'package:flutter/foundation.dart';
import '../models/notification.dart';
import '../services/notification_service.dart';

class NotificationProvider extends ChangeNotifier {
  NotificationProvider();
  static final NotificationProvider instance = NotificationProvider();

  List<NotificationModel> items = const [];
  bool loading = false;
  String? error;

  int get unreadCount => items.where((n) => !n.read).length;

  Future<void> refresh() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      items = await NotificationService.instance.listNotifications();
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<bool> markAllRead() async {
    try {
      await NotificationService.instance.markAllRead();
      items = items.map((n) => n.copyWith(read: true)).toList();
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }
}
