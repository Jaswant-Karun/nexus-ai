import 'package:flutter/material.dart';
import '../../models/notification.dart';
import '../../services/notification_service.dart';
import '../../services/push_notification_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/nexus_state_views.dart';

class NotificationSettingsScreen extends StatefulWidget {
  const NotificationSettingsScreen({super.key});

  @override
  State<NotificationSettingsScreen> createState() => _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState extends State<NotificationSettingsScreen> {
  NotificationPreferencesModel _prefs = const NotificationPreferencesModel();
  NotificationCapabilities _caps = const NotificationCapabilities();
  int _deviceCount = 0;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  final _pushTokenCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _pushTokenCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await NotificationService.instance.getPreferences();
      if (!mounted) return;
      setState(() {
        _prefs = res.preferences;
        _caps = res.capabilities;
        _deviceCount = res.deviceCount;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _update(NotificationPreferencesModel next, Map<String, dynamic> patch) async {
    setState(() {
      _prefs = next;
      _saving = true;
      _error = null;
    });
    try {
      final saved = await NotificationService.instance.updatePreferences(patch);
      if (!mounted) return;
      setState(() {
        _prefs = saved;
        _saving = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _saving = false;
      });
    }
  }

  Future<void> _requestAndRegisterPush() async {
    await PushNotificationService.instance.requestPermission();
    final token = _pushTokenCtrl.text.trim();
    if (token.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('OS notification permission checked. Enter an FCM/device push token to bind with backend.'),
        ),
      );
      return;
    }

    try {
      final caps = await PushNotificationService.instance.registerConfiguredPushToken(token: token);
      if (!mounted) return;
      _pushTokenCtrl.clear();
      setState(() {
        _caps = caps;
        _deviceCount++;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            caps.pushConfigured
                ? 'Push token registered. Server push delivery enabled.'
                : 'Device token saved. Configure FCM_SERVER_KEY or PUSH_WEBHOOK_URL on backend for server push delivery.',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Registration failed: $e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final muted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notification Preferences'),
        actions: [
          if (_saving)
            const Padding(
              padding: EdgeInsets.all(14),
              child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
            ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading
          ? const NexusLoadingState(message: 'Loading notification preferences...')
          : _error != null
              ? NexusErrorState(
                  title: 'Preferences Unavailable',
                  message: _error!,
                  onRetry: _load,
                )
              : Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 600),
                    child: ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: cardBg,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Server Delivery Channels',
                                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: [
                                  _capChip('In-App', true),
                                  _capChip(
                                    'Email${_caps.emailProvider != null ? ' (${_caps.emailProvider})' : ''}',
                                    _caps.emailConfigured,
                                  ),
                                  _capChip(
                                    'Push${_caps.pushProvider != null ? ' (${_caps.pushProvider})' : ''} · $_deviceCount device(s)',
                                    _caps.pushConfigured,
                                  ),
                                  _capChip('SMS', _caps.smsConfigured),
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),

                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: cardBg,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Channels', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('In-App Inbox', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.inAppEnabled,
                                onChanged: (v) => _update(_prefs.copyWith(inAppEnabled: v), {'inAppEnabled': v}),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Email Notifications', style: TextStyle(fontSize: 13.5)),
                                subtitle: Text(
                                  _caps.emailConfigured
                                      ? 'Delivered via configured server mail provider.'
                                      : 'Server SMTP/Resend not configured yet.',
                                  style: TextStyle(fontSize: 11, color: muted),
                                ),
                                value: _prefs.emailEnabled,
                                onChanged: (v) => _update(_prefs.copyWith(emailEnabled: v), {'emailEnabled': v}),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Push Notifications', style: TextStyle(fontSize: 13.5)),
                                subtitle: Text(
                                  _caps.pushConfigured
                                      ? 'Server push active for registered devices.'
                                      : 'Register device token + configure server FCM/webhook.',
                                  style: TextStyle(fontSize: 11, color: muted),
                                ),
                                value: _prefs.pushEnabled,
                                onChanged: (v) => _update(_prefs.copyWith(pushEnabled: v), {'pushEnabled': v}),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),

                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: cardBg,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Event Triggers', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Workflow Completed', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.workflowCompleted,
                                onChanged: (v) => _update(
                                  _prefs.copyWith(workflowCompleted: v),
                                  {'workflowCompleted': v},
                                ),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Workflow Failed', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.workflowFailed,
                                onChanged: (v) => _update(
                                  _prefs.copyWith(workflowFailed: v),
                                  {'workflowFailed': v},
                                ),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Document Processing Completed', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.documentProcessed,
                                onChanged: (v) => _update(
                                  _prefs.copyWith(documentProcessed: v),
                                  {'documentProcessed': v},
                                ),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Document Processing Failed', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.documentFailed,
                                onChanged: (v) => _update(
                                  _prefs.copyWith(documentFailed: v),
                                  {'documentFailed': v},
                                ),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('System & Security Alerts', style: TextStyle(fontSize: 13.5)),
                                value: _prefs.systemAlerts,
                                onChanged: (v) => _update(
                                  _prefs.copyWith(systemAlerts: v),
                                  {'systemAlerts': v},
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),

                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: cardBg,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text('Device Push Token Registration',
                                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _pushTokenCtrl,
                                decoration: const InputDecoration(
                                  labelText: 'FCM / Device Push Token',
                                  hintText: 'Paste device token to bind push notifications',
                                ),
                              ),
                              const SizedBox(height: 10),
                              FilledButton.icon(
                                onPressed: _requestAndRegisterPush,
                                icon: const Icon(Icons.notifications_active_outlined, size: 18),
                                label: const Text('Request Permission & Register Token'),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
    );
  }

  Widget _capChip(String label, bool configured) {
    final color = configured ? AppTheme.accentEmerald : Colors.amber;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        '$label: ${configured ? "Active" : "Not configured"}',
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color),
      ),
    );
  }
}
