import 'package:flutter/material.dart';
import '../../services/admin_service.dart';
import '../../services/auth_service.dart';

class AdminConsoleScreen extends StatefulWidget {
  const AdminConsoleScreen({super.key});

  @override
  State<AdminConsoleScreen> createState() => _AdminConsoleScreenState();
}

class _AdminConsoleScreenState extends State<AdminConsoleScreen> {
  int _tab = 0;
  bool _loading = true;
  String? _error;

  Map<String, dynamic> _summary = {};
  Map<String, dynamic> _system = {};
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _roles = [];
  List<Map<String, dynamic>> _orgs = [];
  Map<String, dynamic> _billing = {};
  Map<String, dynamic> _models = {};
  List<Map<String, dynamic>> _prompts = [];
  Map<String, dynamic> _workflows = {};
  List<Map<String, dynamic>> _logs = [];
  Map<String, dynamic> _security = {};
  List<Map<String, dynamic>> _features = [];
  Map<String, dynamic> _settings = {};

  String _userSearch = '';
  String _logFilter = '';

  static const _tabs = [
    'Overview',
    'Users & RBAC',
    'Orgs & Plan',
    'Models',
    'Prompts',
    'Workflows',
    'Audit & Sec',
    'Features',
  ];

  bool get _hasAdminRole {
    final role = (AuthService.instance.currentUser?.role ?? '').toUpperCase();
    return role == 'ADMIN' || role == 'SYSTEM';
  }

  @override
  void initState() {
    super.initState();
    _loadCurrentTab();
  }

  Future<void> _loadCurrentTab() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      switch (_tab) {
        case 0:
          final res = await Future.wait([
            AdminService.instance.getSummary(),
            AdminService.instance.getSystemHealth(),
          ]);
          _summary = res[0];
          _system = res[1];
          break;
        case 1:
          final res = await Future.wait([
            AdminService.instance.getUsers(search: _userSearch),
            AdminService.instance.getRoles(),
          ]);
          _users = res[0] as List<Map<String, dynamic>>;
          final rolesMap = res[1] as Map<String, dynamic>;
          _roles = ((rolesMap['roles'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
          break;
        case 2:
          final res = await Future.wait([
            AdminService.instance.getOrganizations(),
            AdminService.instance.getBilling(),
          ]);
          _orgs = res[0] as List<Map<String, dynamic>>;
          _billing = res[1] as Map<String, dynamic>;
          break;
        case 3:
          _models = await AdminService.instance.getModels();
          break;
        case 4:
          _prompts = await AdminService.instance.getPrompts();
          break;
        case 5:
          _workflows = await AdminService.instance.getWorkflows();
          break;
        case 6:
          final res = await Future.wait([
            AdminService.instance.getAuditLogs(event: _logFilter),
            AdminService.instance.getSecurity(),
          ]);
          _logs = res[0] as List<Map<String, dynamic>>;
          _security = res[1] as Map<String, dynamic>;
          break;
        case 7:
          final res = await Future.wait([
            AdminService.instance.getFeatures(),
            AdminService.instance.getSettings(),
          ]);
          _features = res[0] as List<Map<String, dynamic>>;
          _settings = res[1] as Map<String, dynamic>;
          break;
      }
      if (!mounted) return;
      setState(() => _loading = false);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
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
        title: const Text('Admin Control Plane', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loadCurrentTab,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: !_hasAdminRole
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: cardBg,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.4)),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.shield_outlined, size: 40, color: Color(0xffef4444)),
                      const SizedBox(height: 12),
                      Text(
                        'Administrator Access Required',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: textPrimary),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Only ADMIN or SYSTEM accounts can inspect platform controls and security logs.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, color: textMuted),
                      ),
                    ],
                  ),
                ),
              ),
            )
          : Column(
              children: [
                // Mobile Horizontal Tab Strip
                SizedBox(
                  height: 52,
                  child: ListView.separated(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    scrollDirection: Axis.horizontal,
                    itemCount: _tabs.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (context, idx) {
                      final selected = _tab == idx;
                      return ChoiceChip(
                        label: Text(
                          _tabs[idx],
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                        ),
                        selected: selected,
                        onSelected: (_) {
                          setState(() => _tab = idx);
                          _loadCurrentTab();
                        },
                      );
                    },
                  ),
                ),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _loadCurrentTab,
                    child: ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                      children: [
                        if (_error != null)
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: const Color(0xffef4444).withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.4)),
                            ),
                            child: Row(
                              children: [
                                Expanded(child: Text(_error!, style: TextStyle(fontSize: 12, color: textPrimary))),
                                TextButton(onPressed: _loadCurrentTab, child: const Text('Retry')),
                              ],
                            ),
                          ),
                        if (_loading)
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 40),
                            child: Center(child: CircularProgressIndicator()),
                          )
                        else
                          _buildTabContent(cardBg, cardBorder, textPrimary, textMuted),
                      ],
                    ),
                  ),
                ),
              ],
            ),
    );
  }

  Widget _buildTabContent(Color cardBg, Color cardBorder, Color textPrimary, Color textMuted) {
    switch (_tab) {
      case 0:
        final services = ((_system['services'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                _miniCard('Users (Active/Total)', '${_summary['activeUsers'] ?? 0} / ${_summary['totalUsers'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
                _miniCard('AI Requests', '${_summary['aiRequests'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
                _miniCard('Workflow Runs', '${_summary['workflowExecutions'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
                _miniCard('Agent Runs', '${_summary['agentExecutions'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
              ],
            ),
            const SizedBox(height: 16),
            Text('System Health Probes', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary)),
            const SizedBox(height: 8),
            ...services.map((s) => _cardRow(
                  title: (s['name'] ?? '').toString(),
                  subtitle: '${s['detail'] ?? ''} · ${s['latencyMs'] == null ? 'Unavailable' : '${s['latencyMs']}ms'}',
                  trailing: Text(
                    (s['status'] ?? 'unknown').toString().toUpperCase(),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: s['status'] == 'healthy' ? const Color(0xff10b981) : const Color(0xfff59e0b),
                    ),
                  ),
                  cardBg: cardBg,
                  cardBorder: cardBorder,
                  textPrimary: textPrimary,
                  textMuted: textMuted,
                )),
          ],
        );

      case 1:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              decoration: const InputDecoration(
                hintText: 'Search users by name or email...',
                prefixIcon: Icon(Icons.search_rounded),
                border: OutlineInputBorder(),
                isDense: true,
              ),
              onSubmitted: (val) {
                _userSearch = val;
                _loadCurrentTab();
              },
            ),
            const SizedBox(height: 12),
            ..._users.map((u) {
              final role = (u['role'] ?? 'MEMBER').toString();
              final locked = u['lockedUntil'] != null;
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: cardBorder),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text((u['name'] ?? '').toString(), style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: textPrimary)),
                              Text((u['email'] ?? '').toString(), style: TextStyle(fontSize: 11, color: textMuted)),
                            ],
                          ),
                        ),
                        DropdownButton<String>(
                          value: ['ADMIN', 'MEMBER', 'GUEST'].contains(role) ? role : 'MEMBER',
                          underline: const SizedBox.shrink(),
                          items: const [
                            DropdownMenuItem(value: 'ADMIN', child: Text('ADMIN', style: TextStyle(fontSize: 12))),
                            DropdownMenuItem(value: 'MEMBER', child: Text('MEMBER', style: TextStyle(fontSize: 12))),
                            DropdownMenuItem(value: 'GUEST', child: Text('GUEST', style: TextStyle(fontSize: 12))),
                          ],
                          onChanged: role == 'SYSTEM'
                              ? null
                              : (next) async {
                                  if (next == null) return;
                                  await AdminService.instance.updateUser(userId: u['id'].toString(), role: next);
                                  _loadCurrentTab();
                                },
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        OutlinedButton(
                          onPressed: () async {
                            await AdminService.instance.updateUser(userId: u['id'].toString(), locked: !locked);
                            _loadCurrentTab();
                          },
                          child: Text(locked ? 'Unlock' : 'Lock', style: const TextStyle(fontSize: 11)),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: () async {
                            await AdminService.instance.updateUser(userId: u['id'].toString(), revokeSessions: true);
                            _loadCurrentTab();
                          },
                          child: const Text('Revoke Sessions', style: TextStyle(fontSize: 11)),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            }),
            const SizedBox(height: 12),
            Text('RBAC Roles (${_roles.length})', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary)),
            const SizedBox(height: 8),
            ..._roles.map((r) => _cardRow(
                  title: '${r['role']} (${((r['permissions'] as List?) ?? []).length} permissions)',
                  subtitle: (r['description'] ?? '').toString(),
                  cardBg: cardBg,
                  cardBorder: cardBorder,
                  textPrimary: textPrimary,
                  textMuted: textMuted,
                )),
          ],
        );

      case 2:
        final activePlan = (_billing['activePlan'] as Map<String, dynamic>?) ?? {};
        final usage = (_billing['usage'] as Map<String, dynamic>?) ?? {};
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _cardRow(
              title: 'Active Plan: ${activePlan['name'] ?? 'FREE'}',
              subtitle: 'Seats: ${usage['seatsUsed'] ?? 0}/${usage['seatsLimit'] ?? 0} · Tokens: ${usage['tokensUsedMonth'] ?? 0}',
              cardBg: cardBg,
              cardBorder: cardBorder,
              textPrimary: textPrimary,
              textMuted: textMuted,
            ),
            const SizedBox(height: 8),
            ..._orgs.map((o) {
              final plan = (o['plan'] ?? 'FREE').toString();
              return _cardRow(
                title: (o['name'] ?? '').toString(),
                subtitle: 'Plan: $plan · Slug: ${o['slug'] ?? ''}',
                trailing: DropdownButton<String>(
                  value: ['FREE', 'PRO', 'ENTERPRISE'].contains(plan) ? plan : 'FREE',
                  underline: const SizedBox.shrink(),
                  items: const [
                    DropdownMenuItem(value: 'FREE', child: Text('FREE', style: TextStyle(fontSize: 11))),
                    DropdownMenuItem(value: 'PRO', child: Text('PRO', style: TextStyle(fontSize: 11))),
                    DropdownMenuItem(value: 'ENTERPRISE', child: Text('ENTERPRISE', style: TextStyle(fontSize: 11))),
                  ],
                  onChanged: (next) async {
                    if (next == null) return;
                    await AdminService.instance.updateBillingPlan(organizationId: o['id'].toString(), plan: next);
                    _loadCurrentTab();
                  },
                ),
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
              );
            }),
          ],
        );

      case 3:
        final providers = ((_models['providers'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
        return Column(
          children: providers
              .map((p) => _cardRow(
                    title: (p['name'] ?? '').toString(),
                    subtitle: '${p['credentialStatus'] ?? ''} · ${((p['models'] as List?) ?? []).length} models',
                    trailing: Text(
                      (p['status'] ?? '').toString().toUpperCase(),
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: p['available'] == true ? const Color(0xff10b981) : textMuted,
                      ),
                    ),
                    cardBg: cardBg,
                    cardBorder: cardBorder,
                    textPrimary: textPrimary,
                    textMuted: textMuted,
                  ))
              .toList(),
        );

      case 4:
        return Column(
          children: _prompts
              .map((p) => _cardRow(
                    title: '${p['name']} (${p['scope']})',
                    subtitle: (p['content'] ?? '').toString(),
                    trailing: Switch(
                      value: p['enabled'] == true,
                      onChanged: (v) async {
                        await AdminService.instance.togglePrompt(id: p['id'].toString(), enabled: v);
                        _loadCurrentTab();
                      },
                    ),
                    cardBg: cardBg,
                    cardBorder: cardBorder,
                    textPrimary: textPrimary,
                    textMuted: textMuted,
                  ))
              .toList(),
        );

      case 5:
        final execs = ((_workflows['executions'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
        return execs.isEmpty
            ? Text('No workflow executions recorded yet.', style: TextStyle(color: textMuted))
            : Column(
                children: execs
                    .map((ex) => _cardRow(
                          title: ((ex['workflow'] as Map<String, dynamic>?)?['name'] ?? 'Workflow').toString(),
                          subtitle: '${ex['status']} · ${ex['durationMs']}ms · ${ex['tokensUsed']} tokens',
                          cardBg: cardBg,
                          cardBorder: cardBorder,
                          textPrimary: textPrimary,
                          textMuted: textMuted,
                        ))
                    .toList(),
              );

      case 6:
        final posture = (_security['posture'] as Map<String, dynamic>?) ?? {};
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                _miniCard('Active Sessions', '${posture['activeSessionsCount'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
                _miniCard('Active Tokens', '${posture['activeApiTokensCount'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
                _miniCard('Failed Logins (7d)', '${posture['failedLogins7d'] ?? 0}', cardBg, cardBorder, textPrimary, textMuted),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: ['', 'auth.', 'admin.', 'token.'].map((f) {
                return ChoiceChip(
                  label: Text(f.isEmpty ? 'All Logs' : f, style: const TextStyle(fontSize: 11)),
                  selected: _logFilter == f,
                  onSelected: (_) {
                    _logFilter = f;
                    _loadCurrentTab();
                  },
                );
              }).toList(),
            ),
            const SizedBox(height: 10),
            ..._logs.take(25).map((l) => _cardRow(
                  title: (l['event'] ?? '').toString(),
                  subtitle: '${l['actorName'] ?? ''} · ${l['ipAddress'] ?? ''} · ${l['createdAt'] ?? ''}',
                  cardBg: cardBg,
                  cardBorder: cardBorder,
                  textPrimary: textPrimary,
                  textMuted: textMuted,
                )),
          ],
        );

      case 7:
      default:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Feature Flags', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary)),
            const SizedBox(height: 8),
            ..._features.map((f) => _cardRow(
                  title: (f['name'] ?? '').toString(),
                  subtitle: (f['description'] ?? '').toString(),
                  trailing: Switch(
                    value: f['enabled'] == true,
                    onChanged: (v) async {
                      await AdminService.instance.toggleFeature(id: f['id'].toString(), enabled: v);
                      _loadCurrentTab();
                    },
                  ),
                  cardBg: cardBg,
                  cardBorder: cardBorder,
                  textPrimary: textPrimary,
                  textMuted: textMuted,
                )),
            const SizedBox(height: 12),
            Text('Master Settings', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary)),
            const SizedBox(height: 8),
            _cardRow(
              title: 'Cluster Maintenance Mode',
              subtitle: 'Rate limit: ${_settings['globalRateLimitPerMin'] ?? 1000} req/min · Max upload: ${_settings['maxUploadSizeMb'] ?? 50} MB',
              trailing: Switch(
                value: _settings['maintenanceMode'] == true,
                onChanged: (v) async {
                  await AdminService.instance.saveSettings({'maintenanceMode': v});
                  _loadCurrentTab();
                },
              ),
              cardBg: cardBg,
              cardBorder: cardBorder,
              textPrimary: textPrimary,
              textMuted: textMuted,
            ),
          ],
        );
    }
  }

  Widget _miniCard(String label, String value, Color bg, Color border, Color textPrimary, Color textMuted) {
    return Container(
      width: 155,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 11, color: textMuted), maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 4),
          Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: textPrimary)),
        ],
      ),
    );
  }

  Widget _cardRow({
    required String title,
    required String subtitle,
    Widget? trailing,
    required Color cardBg,
    required Color cardBorder,
    required Color textPrimary,
    required Color textMuted,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: cardBorder),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: textPrimary)),
                const SizedBox(height: 3),
                Text(subtitle, style: TextStyle(fontSize: 11, color: textMuted), maxLines: 3, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          if (trailing != null) ...[
            const SizedBox(width: 8),
            trailing,
          ],
        ],
      ),
    );
  }
}
