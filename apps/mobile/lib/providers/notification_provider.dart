import 'package:flutter/foundation.dart';
import '../models/notification.dart';
import '../services/notification_service.dart';

class NotificationProvider extends ChangeNotifier {
  NotificationProvider();
  static final NotificationProvider instance = NotificationProvider();

  List<NotificationModel> items = const [];
  NotificationCapabilities capabilities = const NotificationCapabilities();
  int _unreadCount = 0;
  bool loading = false;
  String? error;

  int get unreadCount => _unreadCount;

  Future<void> refresh({String filter = 'all'}) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final res = await NotificationService.instance.fetchInbox(filter: filter);
      items = res.items;
      _unreadCount = res.unreadCount;
      capabilities = res.capabilities;
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  void prependRealtime(NotificationModel item) {
    if (items.any((existing) => existing.id == item.id)) return;
    items = [item, ...items];
    if (!item.read) _unreadCount++;
    notifyListeners();
  }

  Future<void> markRead(String id) async {
    final idx = items.indexWhere((n) => n.id == id);
    if (idx != -1 && !items[idx].read) {
      items = [
        for (var i = 0; i < items.length; i++)
          if (i == idx) items[i].copyWith(read: true, readAt: DateTime.now()) else items[i],
      ];
      _unreadCount = (_unreadCount - 1).clamp(0, items.length);
      notifyListeners();
    }
    try {
      await NotificationService.instance.markRead(id);
    } catch (_) {}
  }

  Future<bool> markAllRead() async {
    try {
      await NotificationService.instance.markAllRead();
      final now = DateTime.now();
      items = items.map((n) => n.copyWith(read: true, readAt: now)).toList();
      _unreadCount = 0;
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }
}
