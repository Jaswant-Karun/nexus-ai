import 'package:flutter/material.dart';
import '../../models/notification.dart';
import '../../providers/notification_provider.dart';
import '../../utils/date_formatter.dart';
import '../../widgets/nexus_state_views.dart';

class NotificationListScreen extends StatefulWidget {
  const NotificationListScreen({super.key});

  @override
  State<NotificationListScreen> createState() => _NotificationListScreenState();
}

class _NotificationListScreenState extends State<NotificationListScreen> {
  final NotificationProvider _provider = NotificationProvider.instance;
  String _filter = 'all';

  @override
  void initState() {
    super.initState();
    _provider.refresh();
  }

  List<NotificationModel> get _filtered {
    if (_filter == 'unread') {
      return _provider.items.where((n) => !n.read).toList();
    }
    if (_filter == 'all') return _provider.items;
    return _provider.items.where((n) => n.kind == _filter).toList();
  }

  IconData _iconForKind(String kind) {
    switch (kind) {
      case 'agent':
        return Icons.smart_toy_rounded;
      case 'workflow':
        return Icons.account_tree_rounded;
      default:
        return Icons.notifications_active_rounded;
    }
  }

  Color _colorForKind(String kind) {
    switch (kind) {
      case 'agent':
        return const Color(0xff6f52c9);
      case 'workflow':
        return const Color(0xff10b981);
      default:
        return const Color(0xff2d6cdf);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'Mark all read',
            onPressed: _provider.items.isEmpty
                ? null
                : () async {
                    final ok = await _provider.markAllRead();
                    if (!context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(ok ? 'Marked all notifications as read.' : 'Failed to update notifications.'),
                      ),
                    );
                  },
            icon: const Icon(Icons.done_all_rounded),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _provider.refresh,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: ListenableBuilder(
        listenable: _provider,
        builder: (context, _) {
          final visible = _filtered;

          return Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: Column(
                children: [
                  const Padding(
                    padding: EdgeInsets.fromLTRB(16, 8, 16, 0),
                    child: NexusConnectivityBanner(),
                  ),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
                    child: Row(
                      children: [
                        for (final opt in const [
                          ('all', 'All'),
                          ('unread', 'Unread'),
                          ('agent', 'Agents'),
                          ('workflow', 'Workflows'),
                          ('system', 'System'),
                        ])
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ChoiceChip(
                              label: Text(opt.$2, style: const TextStyle(fontSize: 11.5)),
                              selected: _filter == opt.$1,
                              onSelected: (_) => setState(() => _filter = opt.$1),
                            ),
                          ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: _provider.loading && _provider.items.isEmpty
                        ? const NexusLoadingState(message: 'Loading workspace notifications...')
                        : _provider.error != null && _provider.items.isEmpty
                            ? NexusErrorState(
                                title: 'Notifications Unavailable',
                                message: _provider.error!,
                                onRetry: _provider.refresh,
                                onSecondaryAction: () => OfflineMatrixSheet.show(context),
                              )
                            : visible.isEmpty
                                ? NexusEmptyState(
                                    icon: Icons.notifications_none_rounded,
                                    title: 'No notifications',
                                    description:
                                        'Activity from agents, workflows, and uploaded files will appear here.',
                                    actionLabel: 'Refresh',
                                    onAction: _provider.refresh,
                                  )
                                : RefreshIndicator(
                                    onRefresh: _provider.refresh,
                                    child: ListView.separated(
                                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 28),
                                      itemCount: visible.length,
                                      separatorBuilder: (_, __) => const SizedBox(height: 10),
                                      itemBuilder: (context, index) {
                                        final item = visible[index];
                                        final color = _colorForKind(item.kind);
                                        return Container(
                                          padding: const EdgeInsets.all(14),
                                          decoration: BoxDecoration(
                                            color: cardBg,
                                            borderRadius: BorderRadius.circular(16),
                                            border: Border.all(
                                              color: item.read
                                                  ? cardBorder
                                                  : color.withValues(alpha: 0.6),
                                              width: 1.2,
                                            ),
                                          ),
                                          child: Row(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Container(
                                                width: 40,
                                                height: 40,
                                                decoration: BoxDecoration(
                                                  color: color.withValues(alpha: isDark ? 0.2 : 0.12),
                                                  borderRadius: BorderRadius.circular(12),
                                                ),
                                                child: Icon(_iconForKind(item.kind), color: color, size: 20),
                                              ),
                                              const SizedBox(width: 12),
                                              Expanded(
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Row(
                                                      children: [
                                                        Expanded(
                                                          child: Text(
                                                            item.title,
                                                            style: TextStyle(
                                                              fontWeight: FontWeight.w700,
                                                              fontSize: 13.5,
                                                              color: textPrimary,
                                                            ),
                                                          ),
                                                        ),
                                                        const SizedBox(width: 6),
                                                        Text(
                                                          DateFormatter.relative(item.createdAt.toLocal()),
                                                          style: TextStyle(fontSize: 11, color: textMuted),
                                                        ),
                                                      ],
                                                    ),
                                                    const SizedBox(height: 4),
                                                    Text(
                                                      item.body,
                                                      style: TextStyle(
                                                        color: textMuted,
                                                        fontSize: 12.5,
                                                        height: 1.35,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            ],
                                          ),
                                        );
                                      },
                                    ),
                                  ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
