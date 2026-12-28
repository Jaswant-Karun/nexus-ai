import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../admin/admin_console_screen.dart';
import '../agents/agent_list.dart';
import '../analytics/analytics_dashboard.dart';
import '../intelligence/local_intelligence_screen.dart';
import '../chatbot/chat_screen_page.dart';
import '../guide/how_to_use_screen.dart';
import '../knowledge/knowledge_screen.dart';
import '../knowledge/knowledge_graph_screen.dart';
import '../memory/memory_screen.dart';
import '../search/search_research_screen.dart';
import '../notifications/notification_list.dart';
import '../profile/profile_screen.dart';
import '../projects/project_list_screen.dart';
import '../reports/report_list.dart';
import '../settings/api_settings.dart';
import '../settings/settings_screen.dart';
import '../tokens/token_screen.dart';
import '../workflows/workflow_list.dart';
import '../../providers/notification_provider.dart';
import '../../services/analytics_service.dart';
import '../../services/auth_service.dart';
import '../../services/connectivity_service.dart';
import '../../services/push_notification_service.dart';
import '../../services/streak_service.dart';
import '../../widgets/nexus_state_views.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _selectedIndex = 0;
  PlatformAnalyticsData? _stats;
  bool _loadingStats = true;
  String? _statsError;

  static const _blue = Color(0xff4f52ea);
  static const _muted = Color(0xff6c7890);

  @override
  void initState() {
    super.initState();
    _loadDashboardStats();
    if (!AuthService.instance.isOfflineMode) {
      NotificationProvider.instance.refresh();
      PushNotificationService.instance.startRealtimeStream();
    }
  }

  Future<void> _loadDashboardStats() async {
    if (AuthService.instance.isOfflineMode) {
      if (!mounted) return;
      setState(() {
        _loadingStats = false;
        _stats = null;
        _statsError = null;
      });
      return;
    }
    setState(() {
      _loadingStats = true;
      _statsError = null;
    });
    try {
      final data = await AnalyticsService.instance.fetchDashboardOverview(range: '30d');
      await NotificationProvider.instance.refresh();
      if (!mounted) return;
      setState(() {
        _stats = data;
        _loadingStats = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _statsError = e.toString();
        _loadingStats = false;
      });
    }
  }

  bool get _darkMode => Theme.of(context).brightness == Brightness.dark;

  void _toggleTheme() {
    setState(() {
      if (themeNotifier.value == ThemeMode.dark) {
        themeNotifier.value = ThemeMode.light;
      } else {
        themeNotifier.value = ThemeMode.dark;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final pages = [
      _homePage(context),
      const ChatScreenPage(key: PageStorageKey('ChatScreenPage')),
      const AgentListScreen(key: PageStorageKey('AgentListScreen')),
      const WorkflowListScreen(key: PageStorageKey('WorkflowListScreen')),
      const KnowledgeScreen(key: PageStorageKey('KnowledgeScreen')),
      ProfileScreen(key: const PageStorageKey('ProfileScreen'), onThemeToggle: _toggleTheme, isDark: isDark),
    ];

    return Scaffold(
      body: SafeArea(
        child: IndexedStack(
          index: _selectedIndex,
          children: pages,
        ),
      ),
      bottomNavigationBar: NavigationBar(
        height: 64,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        selectedIndex: _selectedIndex,
        onDestinationSelected: (index) => setState(() => _selectedIndex = index),
        elevation: 0,
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded, color: _blue),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.smart_toy_outlined),
            selectedIcon: Icon(Icons.smart_toy_rounded, color: _blue),
            label: 'Chat',
          ),
          NavigationDestination(
            icon: Icon(Icons.groups_outlined),
            selectedIcon: Icon(Icons.groups_rounded, color: _blue),
            label: 'Agents',
          ),
          NavigationDestination(
            icon: Icon(Icons.account_tree_outlined),
            selectedIcon: Icon(Icons.account_tree_rounded, color: _blue),
            label: 'Flows',
          ),
          NavigationDestination(
            icon: Icon(Icons.psychology_outlined),
            selectedIcon: Icon(Icons.psychology_rounded, color: _blue),
            label: 'Docs',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded, color: _blue),
            label: 'Profile',
          ),
        ],
      ),
    );
    }

  Widget _homePage(BuildContext context) {
    return CustomScrollView(
      slivers: [
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
          sliver: SliverToBoxAdapter(child: _header(context)),
        ),
        const SliverPadding(
          padding: EdgeInsets.fromLTRB(16, 10, 16, 0),
          sliver: SliverToBoxAdapter(child: NexusConnectivityBanner()),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
          sliver: SliverToBoxAdapter(child: _welcomeCard(context)),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
          sliver: SliverToBoxAdapter(child: _sectionTitle(context, 'AI Overview', 'View live')),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          sliver: SliverToBoxAdapter(child: _metrics(context)),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
          sliver: SliverToBoxAdapter(child: _sectionTitle(context, 'Platform modules', '5 active')),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          sliver: SliverToBoxAdapter(child: _quickActions(context)),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 32),
          sliver: SliverToBoxAdapter(child: _recentActivity(context)),
        ),
      ],
    );
  }

  Widget _header(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final user = AuthService.instance.currentUser;
    final displayName = (user?.name.isNotEmpty ?? false) ? user!.name : 'Workspace Member';
    final displayOrg = (user?.orgName.isNotEmpty ?? false) ? user!.orgName : 'NEXUS AI';

    return Row(
      children: [
        Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(13),
            boxShadow: [
              BoxShadow(
                color: const Color(0xff4341cf).withValues(alpha: 0.28),
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(13),
            child: Image.asset(
              'assets/icons/app_icon.png',
              fit: BoxFit.cover,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(displayOrg,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    color: isDark ? const Color(0xff94a3b8) : _muted,
                    fontWeight: FontWeight.w600,
                  )),
              Row(
                children: [
                  Flexible(
                    child: Text(
                      displayName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white : const Color(0xff0f172a),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ValueListenableBuilder<StreakData>(
                    valueListenable: StreakService.streakNotifier,
                    builder: (context, streak, _) {
                      return GestureDetector(
                        onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(builder: (_) => ProfileScreen(isDark: isDark)),
                          );
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xff10b981).withValues(alpha: 0.15),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xff10b981).withValues(alpha: 0.4)),
                          ),
                          child: Text(
                            '🔥 ${streak.currentStreak}d',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: Color(0xff10b981),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
        // Bilingual Guide Button
        IconButton(
          visualDensity: VisualDensity.compact,
          tooltip: 'How to Use Guide',
          icon: const Text('📖', style: TextStyle(fontSize: 17)),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const HowToUseScreen()),
            );
          },
        ),
        // Theme toggle button
        IconButton(
          visualDensity: VisualDensity.compact,
          tooltip: 'Toggle Theme',
          icon: Icon(_darkMode ? Icons.light_mode_rounded : Icons.dark_mode_rounded, size: 20),
          onPressed: _toggleTheme,
        ),
        // Settings
        IconButton(
          visualDensity: VisualDensity.compact,
          tooltip: 'Settings',
          icon: const Icon(Icons.settings_outlined, size: 20),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const SettingsScreen()),
            );
          },
        ),
        // Notifications backed by live NotificationProvider
        ListenableBuilder(
          listenable: NotificationProvider.instance,
          builder: (context, _) {
            final unread = NotificationProvider.instance.unreadCount;
            return IconButton(
              visualDensity: VisualDensity.compact,
              tooltip: 'Notifications',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const NotificationListScreen()),
                );
              },
              icon: unread > 0
                  ? Badge(
                      label: Text('$unread'),
                      child: const Icon(Icons.notifications_none_rounded, size: 22),
                    )
                  : const Icon(Icons.notifications_none_rounded, size: 22),
            );
          },
        ),
      ],
    );
  }

  Widget _welcomeCard(BuildContext context) {
    final orgPlan = (AuthService.instance.currentUser?.orgPlan ?? 'WORKSPACE').toUpperCase();
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(
          colors: [Color(0xff3737a7), Color(0xff4f52ea)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        boxShadow: [
          BoxShadow(
            color: const Color(0xff4f52ea).withValues(alpha: 0.3),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            runSpacing: 6,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(orgPlan,
                    style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold)),
              ),
              ListenableBuilder(
                listenable: ConnectivityService.instance,
                builder: (_, __) {
                  final conn = ConnectivityService.instance;
                  return Text(
                    conn.isOnline
                        ? 'Online${conn.latencyMs != null ? ' · ${conn.latencyMs}ms' : ''}'
                        : 'Offline · Limited Mode',
                    style: const TextStyle(color: Color(0xffc7d7fe), fontSize: 11),
                  );
                },
              ),
            ],
          ),
          const SizedBox(height: 12),
          const Text(
            'Universal Adaptive\nIntelligence Platform',
            style: TextStyle(
              color: Colors.white,
              fontSize: 22,
              fontWeight: FontWeight.w900,
              height: 1.2,
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Deploy autonomous agents, trigger visual workflows, and query your vector knowledge base.',
            style: TextStyle(color: Color(0xffdce8ff), fontSize: 12, height: 1.3),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: [
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: Colors.white,
                  foregroundColor: _blue,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                ),
                onPressed: () => setState(() => _selectedIndex = 1),
                icon: const Icon(Icons.chat_bubble_rounded, size: 16),
                label: const Text('Start AI Chat', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
              ),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white,
                  side: const BorderSide(color: Colors.white70),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                ),
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const HowToUseScreen()),
                  );
                },
                icon: const Icon(Icons.menu_book_rounded, size: 16),
                label: const Text('Guide (தமிழ்)', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
          const SizedBox(height: 14),
          ValueListenableBuilder<StreakData>(
            valueListenable: StreakService.streakNotifier,
            builder: (context, streak, _) {
              final daysInCycle = streak.currentStreak % 7 == 0 ? 7 : (streak.currentStreak % 7);
              return Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.22),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white.withValues(alpha: 0.15)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Text('🔥', style: TextStyle(fontSize: 15)),
                            const SizedBox(width: 6),
                            Text(
                              '${streak.currentStreak}-Day Active Streak',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xff10b981).withValues(alpha: 0.2),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            streak.isActiveToday ? 'Day Checked In ✅' : 'Check In Active',
                            style: const TextStyle(
                              color: Color(0xff86efac),
                              fontSize: 10.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: LinearProgressIndicator(
                        value: daysInCycle / 7.0,
                        minHeight: 5,
                        backgroundColor: Colors.white.withValues(alpha: 0.15),
                        valueColor: const AlwaysStoppedAnimation<Color>(Color(0xff4ade80)),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Milestone: $daysInCycle/7 days to weekly reward (Best: ${streak.bestStreak}d)',
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.75),
                        fontSize: 10,
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _sectionTitle(BuildContext context, String title, String action) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          title,
          style: TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w800,
            color: isDark ? Colors.white : const Color(0xff0f172a),
          ),
        ),
        Text(action, style: const TextStyle(color: _blue, fontSize: 12, fontWeight: FontWeight.w600)),
      ],
    );
  }

  Widget _metrics(BuildContext context) {
    if (AuthService.instance.isOfflineMode && _stats == null) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: _blue.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: _blue.withValues(alpha: 0.25)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Row(
              children: [
                Icon(Icons.offline_bolt_rounded, size: 18, color: _blue),
                SizedBox(width: 8),
                Text(
                  'Standalone On-Device Mode Active',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                ),
              ],
            ),
            const SizedBox(height: 6),
            const Text(
              'On-device chat (ML-Core), PII redaction, hardware NPU probe, and offline preferences run directly on your phone without a laptop. Multi-agent AWSE, Qdrant RAG, and PostgreSQL sync require a connected server.',
              style: TextStyle(fontSize: 11.5),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.tonalIcon(
                  onPressed: () => setState(() => _selectedIndex = 1),
                  icon: const Icon(Icons.smart_toy_rounded, size: 16),
                  label: const Text('Open On-Device Chat', style: TextStyle(fontSize: 12)),
                ),
                OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(builder: (_) => const ApiSettingsScreen()),
                  ),
                  icon: const Icon(Icons.dns_outlined, size: 16),
                  label: const Text('Connect Server', style: TextStyle(fontSize: 12)),
                ),
              ],
            ),
          ],
        ),
      );
    }
    if (_loadingStats && _stats == null) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 20),
        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    }
    if (_statsError != null && _stats == null) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xffef4444).withValues(alpha: 0.1),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.35)),
        ),
        child: Row(
          children: [
            Expanded(
              child: Text(
                'Live telemetry unavailable: $_statsError',
                style: const TextStyle(fontSize: 12),
              ),
            ),
            TextButton(onPressed: _loadDashboardStats, child: const Text('Retry')),
          ],
        ),
      );
    }

    final d = _stats!;
    final tokens = d.totalTokens.current.toDouble();
    final tokensText = tokens >= 1000000
        ? '${(tokens / 1000000).toStringAsFixed(1)}M'
        : tokens >= 1000
            ? '${(tokens / 1000).toStringAsFixed(1)}K'
            : '${tokens.toInt()}';
    final latencyText = d.avgLatencyMs.value == null ? 'N/A' : '${d.avgLatencyMs.value!.round()}ms';

    return Column(
      children: [
        Row(
          children: [
            _metricCard(context, '${d.aiRequests.current.toInt()}', 'AI Requests ($tokensText tok)', Icons.psychology_rounded, const Color(0xff4f52ea)),
            const SizedBox(width: 10),
            _metricCard(context, '${d.workflowCompleted} / ${d.workflowFailed}', 'Workflows Ok/Fail', Icons.bolt_rounded, const Color(0xff10b981)),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _metricCard(context, '${d.activeAgents}/${d.deployedAgents}', 'Active Agents (${d.agentExecutions.current.toInt()} runs)', Icons.smart_toy_rounded, const Color(0xff8b5cf6)),
            const SizedBox(width: 10),
            _metricCard(context, latencyText, 'Latency · ${d.ragQueries.current.toInt()} RAG', Icons.speed_rounded, const Color(0xff06b6d4)),
          ],
        ),
      ],
    );
  }

  Widget _metricCard(BuildContext context, String value, String label, IconData icon, Color color) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: cardBg,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: cardBorder, width: 1.2),
          boxShadow: isDark
              ? [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.35),
                    blurRadius: 10,
                    offset: const Offset(0, 4),
                  ),
                ]
              : [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.04),
                    blurRadius: 8,
                    offset: const Offset(0, 2),
                  ),
                ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: color.withValues(alpha: isDark ? 0.2 : 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(icon, color: color, size: 18),
            ),
            const SizedBox(height: 12),
            Text(value, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: textPrimary)),
            const SizedBox(height: 2),
            Text(label, style: TextStyle(fontSize: 10, color: textMuted, fontWeight: FontWeight.w500)),
          ],
        ),
      ),
    );
  }

  Widget _quickActions(BuildContext context) {
    return Column(
      children: [
        Row(
          children: [
            _actionBtn(context, Icons.smart_toy_rounded, 'Ask AI Agent', const Color(0xff4f52ea), () {
              setState(() => _selectedIndex = 1);
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.groups_rounded, '14 AI Agents', const Color(0xff8b5cf6), () {
              setState(() => _selectedIndex = 2);
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.account_tree_rounded, 'Workflows', const Color(0xff9333ea), () {
              setState(() => _selectedIndex = 3);
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.psychology_rounded, 'Knowledge RAG', const Color(0xff06b6d4), () {
              setState(() => _selectedIndex = 4);
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.folder_special_rounded, 'Projects & Tasks', const Color(0xff10b981), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const ProjectListScreen()),
              );
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.generating_tokens_rounded, 'Tokens & Quotas', const Color(0xffec4899), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const TokenScreen()),
              );
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.memory_rounded, 'AI Memory', const Color(0xff8b5cf6), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const MemoryScreen()),
              );
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.hub_rounded, 'Knowledge Graph', const Color(0xff0ea5e9), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const KnowledgeGraphScreen()),
              );
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.memory_rounded, 'Local Intelligence', const Color(0xff4f52ea), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const LocalIntelligenceScreen()),
              );
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.travel_explore_rounded, 'Web Search & Research', const Color(0xff38bdf8), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const SearchResearchScreen()),
              );
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.insights_rounded, 'Live Analytics', const Color(0xfff59e0b), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const AnalyticsDashboardScreen()),
              );
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.assessment_rounded, 'Intelligence Reports', const Color(0xff14b8a6), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const ReportListScreen()),
              );
            }),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _actionBtn(context, Icons.settings_rounded, 'Platform Config', const Color(0xff64748b), () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const SettingsScreen()),
              );
            }),
            const SizedBox(width: 10),
            _actionBtn(context, Icons.hub_outlined, 'Agent Workflows', const Color(0xff6366f1), () {
              setState(() => _selectedIndex = 3);
            }),
          ],
        ),
        if ((AuthService.instance.currentUser?.role ?? '').toUpperCase() == 'ADMIN' ||
            (AuthService.instance.currentUser?.role ?? '').toUpperCase() == 'SYSTEM') ...[
          const SizedBox(height: 10),
          Row(
            children: [
              _actionBtn(context, Icons.admin_panel_settings_rounded, 'Admin Console', const Color(0xffef4444), () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const AdminConsoleScreen()),
                );
              }),
              const SizedBox(width: 10),
              _actionBtn(context, Icons.analytics_rounded, 'Cluster Analytics', const Color(0xff4f52ea), () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const AnalyticsDashboardScreen()),
                );
              }),
            ],
          ),
        ],
      ],
    );
  }

  Widget _actionBtn(BuildContext context, IconData icon, String label, Color color, VoidCallback onTap) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);

    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: cardBg,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: cardBorder, width: 1.2),
            boxShadow: isDark
                ? [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.35),
                      blurRadius: 10,
                      offset: const Offset(0, 4),
                    ),
                  ]
                : [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.04),
                      blurRadius: 8,
                      offset: const Offset(0, 2),
                    ),
                  ],
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: isDark ? 0.2 : 0.12),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(icon, color: color, size: 20),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: textPrimary),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _recentActivity(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);
    final items = _stats?.recentActivity ?? [];

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: cardBorder, width: 1.2),
        boxShadow: isDark
            ? [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.35),
                  blurRadius: 10,
                  offset: const Offset(0, 4),
                ),
              ]
            : [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.04),
                  blurRadius: 8,
                  offset: const Offset(0, 2),
                ),
              ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Recent Persisted Activity', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: textPrimary)),
              TextButton(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const AnalyticsDashboardScreen()),
                  );
                },
                child: const Text('All Metrics', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (items.isEmpty)
            Text(
              _loadingStats ? 'Loading telemetry...' : 'No recent persisted events yet.',
              style: TextStyle(fontSize: 12, color: textMuted),
            )
          else
            ...items.take(4).toList().asMap().entries.map((entry) {
              final idx = entry.key;
              final item = entry.value;
              final icon = item.kind == 'workflow'
                  ? Icons.account_tree_rounded
                  : item.kind == 'agent'
                      ? Icons.smart_toy_rounded
                      : item.kind == 'rag'
                          ? Icons.search_rounded
                          : Icons.auto_awesome;
              final color = item.status.contains('FAIL')
                  ? const Color(0xffef4444)
                  : const Color(0xff10b981);
              return Column(
                children: [
                  if (idx > 0) Divider(height: 16, color: cardBorder),
                  _activityTile(context, icon, color, item.title, item.subtitle),
                ],
              );
            }),
        ],
      ),
    );
  }

  Widget _activityTile(BuildContext context, IconData icon, Color color, String title, String subtitle) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(7),
          decoration: BoxDecoration(
            color: color.withValues(alpha: isDark ? 0.2 : 0.12),
            shape: BoxShape.circle,
          ),
          child: Icon(icon, color: color, size: 16),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: textPrimary)),
              Text(subtitle, style: TextStyle(fontSize: 10, color: textMuted)),
            ],
          ),
        ),
      ],
    );
  }
}
