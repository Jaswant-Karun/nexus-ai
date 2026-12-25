import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import '../models/notification.dart';
import '../providers/notification_provider.dart';
import 'auth_service.dart';
import 'notification_service.dart';

class PushNotificationService {
  PushNotificationService._();
  static final PushNotificationService instance = PushNotificationService._();

  static const MethodChannel _channel = MethodChannel('com.nexus.ai/push_notifications');

  http.Client? _streamClient;
  bool _listening = false;

  Future<bool> requestPermission() async {
    if (kIsWeb || !Platform.isAndroid) return false;
    try {
      return (await _channel.invokeMethod<bool>('requestPermission')) ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> showLocalNotification({
    required String title,
    required String body,
    String? deepLink,
  }) async {
    if (kIsWeb || !Platform.isAndroid) return;
    try {
      await _channel.invokeMethod<bool>('showLocalNotification', {
        'title': title,
        'body': body,
        if (deepLink != null && deepLink.isNotEmpty) 'deepLink': deepLink,
      });
    } catch (_) {}
  }

  Future<NotificationCapabilities> registerConfiguredPushToken({
    required String token,
    String? deviceLabel,
  }) async {
    final platform = kIsWeb
        ? 'web'
        : Platform.isIOS
            ? 'ios'
            : 'android';
    return NotificationService.instance.registerPushToken(
      token: token,
      platform: platform,
      provider: 'fcm',
      deviceLabel: deviceLabel ?? (kIsWeb ? 'Web Browser' : Platform.operatingSystem),
    );
  }

  /// Opens an authenticated SSE subscription to /api/notifications/stream for live alerts.
  Future<void> startRealtimeStream() async {
    final token = AuthService.instance.token;
    if (_listening || token == null || token.isEmpty) return;
    _listening = true;
    await ApiConfig.init();

    final client = http.Client();
    _streamClient = client;

    try {
      final req = http.Request('GET', Uri.parse(ApiConfig.notificationsStreamUrl))
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['Accept'] = 'text/event-stream';

      final res = await client.send(req).timeout(const Duration(seconds: 12));
      if (res.statusCode != 200) {
        _listening = false;
        client.close();
        return;
      }

      var buffer = '';
      await for (final chunk in res.stream.transform(utf8.decoder)) {
        buffer += chunk;
        final frames = buffer.split('\n\n');
        buffer = frames.removeLast();
        for (final frame in frames) {
          if (!frame.contains('event: notification')) continue;
          for (final line in frame.split('\n')) {
            final trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            try {
              final json = jsonDecode(trimmed.substring(5).trim());
              if (json is Map<String, dynamic>) {
                final model = NotificationModel.fromJson(json);
                NotificationProvider.instance.prependRealtime(model);
                await showLocalNotification(
                  title: model.title,
                  body: model.body,
                  deepLink: model.deepLink,
                );
              }
            } catch (_) {}
          }
        }
      }
    } catch (_) {
      // Non-fatal: Inbox refresh continues on foreground/navigation
    } finally {
      _listening = false;
      if (_streamClient == client) {
        _streamClient = null;
      }
      client.close();
    }
  }

  void stopRealtimeStream() {
    _listening = false;
    try {
      _streamClient?.close();
    } catch (_) {}
    _streamClient = null;
  }
}
