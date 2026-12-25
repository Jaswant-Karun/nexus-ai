import '../config/api_config.dart';
import '../models/notification.dart';
import 'api_service.dart';

class NotificationService {
  NotificationService._();
  static final NotificationService instance = NotificationService._();

  Future<List<NotificationModel>> listNotifications() async {
    final res = await ApiService.instance.get(ApiConfig.notificationsUrl);
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map<String, dynamic>>()
          .map(NotificationModel.fromJson)
          .toList();
    }
    return const [];
  }

  Future<void> markAllRead() async {
    await ApiService.instance.patch(
      ApiConfig.notificationsUrl,
      body: const {'action': 'read-all'},
    );
  }
}
