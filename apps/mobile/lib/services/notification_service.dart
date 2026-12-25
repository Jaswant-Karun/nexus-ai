import '../config/api_config.dart';
import '../models/notification.dart';
import 'api_service.dart';

class NotificationService {
  NotificationService._();
  static final NotificationService instance = NotificationService._();

  Future<({List<NotificationModel> items, int unreadCount, NotificationCapabilities capabilities})>
      fetchInbox({String filter = 'all', int limit = 50}) async {
    final uri = Uri.parse(ApiConfig.notificationsUrl).replace(
      queryParameters: {'filter': filter, 'limit': '$limit'},
    );
    final res = await ApiService.instance.get(uri.toString());
    if (res is Map<String, dynamic>) {
      final list = (res['data'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(NotificationModel.fromJson)
          .toList();
      final unread = (res['unreadCount'] as num?)?.toInt() ?? list.where((n) => !n.read).length;
      final caps = NotificationCapabilities.fromJson(res['capabilities'] as Map<String, dynamic>?);
      return (items: list, unreadCount: unread, capabilities: caps);
    }
    return (items: const <NotificationModel>[], unreadCount: 0, capabilities: const NotificationCapabilities());
  }

  Future<List<NotificationModel>> listNotifications({String filter = 'all'}) async {
    final res = await fetchInbox(filter: filter);
    return res.items;
  }

  Future<void> markRead(String id) async {
    await ApiService.instance.patch(
      ApiConfig.notificationsUrl,
      body: {'action': 'read', 'id': id},
    );
  }

  Future<void> markAllRead() async {
    await ApiService.instance.patch(
      ApiConfig.notificationsUrl,
      body: const {'action': 'read-all'},
    );
  }

  Future<void> deleteNotification(String id) async {
    await ApiService.instance.patch(
      ApiConfig.notificationsUrl,
      body: {'action': 'delete', 'id': id},
    );
  }

  Future<({NotificationPreferencesModel preferences, NotificationCapabilities capabilities, int deviceCount})>
      getPreferences() async {
    final res = await ApiService.instance.get(ApiConfig.notificationsPreferencesUrl);
    if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
      return (
        preferences: NotificationPreferencesModel.fromJson(res['data'] as Map<String, dynamic>),
        capabilities: NotificationCapabilities.fromJson(res['capabilities'] as Map<String, dynamic>?),
        deviceCount: (res['devices'] as List? ?? const []).length,
      );
    }
    return (
      preferences: const NotificationPreferencesModel(),
      capabilities: const NotificationCapabilities(),
      deviceCount: 0,
    );
  }

  Future<NotificationPreferencesModel> updatePreferences(Map<String, dynamic> patch) async {
    final res = await ApiService.instance.put(
      ApiConfig.notificationsPreferencesUrl,
      body: patch,
    );
    if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
      return NotificationPreferencesModel.fromJson(res['data'] as Map<String, dynamic>);
    }
    throw const ApiException('Failed to save notification preferences.');
  }

  Future<NotificationCapabilities> registerPushToken({
    required String token,
    String platform = 'android',
    String provider = 'fcm',
    String? deviceLabel,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.notificationsPushTokenUrl,
      body: {
        'token': token,
        'platform': platform,
        'provider': provider,
        if (deviceLabel != null && deviceLabel.isNotEmpty) 'deviceLabel': deviceLabel,
      },
    );
    if (res is Map<String, dynamic>) {
      return NotificationCapabilities.fromJson(res['capabilities'] as Map<String, dynamic>?);
    }
    return const NotificationCapabilities();
  }
}
