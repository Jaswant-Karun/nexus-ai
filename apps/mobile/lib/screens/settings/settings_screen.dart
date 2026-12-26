import 'package:flutter/material.dart';
import '../../config/api_config.dart';
import '../../config/routes.dart';
import '../../services/ai_service.dart';
import '../../services/analytics_service.dart';
import '../../services/auth_service.dart';
import '../../services/biometric_service.dart';
import '../../services/connectivity_service.dart';
import '../../services/preferences_service.dart';
import '../../services/token_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/nexus_state_views.dart';
import '../guide/how_to_use_screen.dart';
import '../tokens/token_screen.dart';
import 'api_settings.dart';
import 'snapdragon_lab_screen.dart';

class SettingsScreen extends StatefulWidget {
  final VoidCallback? onThemeToggle;
  final bool isDark;

  const SettingsScreen({super.key, this.onThemeToggle, this.isDark = false});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  int _selectedTab = 0;

  bool _notifications = true;
  bool _biometric = true;
  bool _biometricSupported = false;
  bool _hardwareAccel = true;

  bool _loading = true;
  String? _loadError;

  List<Map<String, dynamic>> _providers = const [];
  List<ApiToken> _tokens = const [];
  PlatformAnalyticsData? _usage;

  static const _blue = Color(0xff4f52ea);
  static const _tabs = ['General', 'AI Models', 'Security', 'Workspace Plan'];

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });

    await PreferencesService.instance.syncFromBackend();
    final notif = await PreferencesService.instance.getNotificationsEnabled();
    final hwAccel = await PreferencesService.instance.getHardwareAccelEnabled();
    final bioEnabled = await BiometricService.isBiometricsEnabled();
    final bioSupported = await BiometricService.isDeviceSupported();

    List<Map<String, dynamic>> providers = const [];
    List<ApiToken> tokens = const [];
    PlatformAnalyticsData? usage;
    String? err;

    try {
      final results = await Future.wait([
        AiService.instance.getModelCatalog().catchError((_) => <String, dynamic>{}),
        TokenService.instance.getTokens().catchError((_) => <ApiToken>[]),
        AnalyticsService.instance.fetchDashboardOverview(range: '30d').then<PlatformAnalyticsData?>((v) => v).catchError((_) => null),
      ]);
      final catalog = results[0] as Map<String, dynamic>;
      providers = ((catalog['providers'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
      tokens = results[1] as List<ApiToken>;
      usage = results[2] as PlatformAnalyticsData?;
      await AuthService.instance.fetchProfile();
    } catch (e) {
      err = e.toString();
    }

    if (!mounted) return;
    setState(() {
      _notifications = notif;
      _hardwareAccel = hwAccel;
      _biometric = bioEnabled;
      _biometricSupported = bioSupported;
      _providers = providers;
      _tokens = tokens;
      _usage = usage;
      _loadError = err;
      _loading = false;
    });
  }

  Future<void> _onBiometricChanged(bool enable) async {
    if (enable) {
      final res = await BiometricService.authenticate(
        reason: 'Authenticate to enable biometric unlock',
      );
      if (!mounted) return;
      if (res.success) {
        setState(() => _biometric = true);
        await BiometricService.setBiometricsEnabled(true);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Biometric unlock enabled.'),
            backgroundColor: Color(0xff10b981),
          ),
        );
      } else {
        setState(() => _biometric = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(res.message), backgroundColor: const Color(0xffef4444)),
        );
      }
    } else {
      setState(() => _biometric = false);
      await BiometricService.setBiometricsEnabled(false);
    }
  }

  int get _currentThemeIndex {
    switch (themeNotifier.value) {
      case ThemeMode.light:
        return 0;
      case ThemeMode.dark:
        return 1;
      case ThemeMode.system:
        return 2;
    }
  }

  Future<void> _setTheme(int val) async {
    final next = val == 0 ? ThemeMode.light : (val == 1 ? ThemeMode.dark : ThemeMode.system);
    await PreferencesService.instance.setThemeMode(next);
    if (mounted) setState(() {});
  }

  int get _availableProviderCount => _providers.where((p) => p['available'] == true).length;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final innerBg = isDark ? const Color(0xff070a12) : const Color(0xfff8fafc);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);
    final user = AuthService.instance.currentUser;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Settings', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 17)),
        actions: [
          IconButton(
            tooltip: 'Refresh live settings telemetry',
            icon: const Icon(Icons.refresh_rounded, size: 20),
            onPressed: _loadAll,
          ),
          IconButton(
            tooltip: 'Token Vault',
            icon: const Icon(Icons.vpn_key_rounded, size: 20),
            onPressed: () {
              Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const TokenScreen()));
            },
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: RefreshIndicator(
            onRefresh: _loadAll,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 40),
              children: [
                const NexusConnectivityBanner(),
                if (_loadError != null) ...[
                  const SizedBox(height: 8),
                  Text(_loadError!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                ],
                const SizedBox(height: 10),
                _buildLiveMetricCards(cardBg, cardBorder, textPrimary, textMuted, user),
                const SizedBox(height: 18),

                SizedBox(
                  height: 38,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: _tabs.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (context, idx) {
                      final isSelected = _selectedTab == idx;
                      return InkWell(
                        onTap: () => setState(() => _selectedTab = idx),
                        borderRadius: BorderRadius.circular(10),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                          decoration: BoxDecoration(
                            color: isSelected ? _blue : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: isSelected ? _blue : cardBorder),
                          ),
                          child: Center(
                            child: Text(
                              _tabs[idx],
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                                color: isSelected ? Colors.white : textMuted,
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(height: 16),

                if (_selectedTab == 0)
                  _buildGeneralTab(isDark, cardBg, cardBorder, textPrimary, textMuted)
                else if (_selectedTab == 1)
                  _buildAiModelsTab(cardBg, cardBorder, innerBg, textPrimary, textMuted)
                else if (_selectedTab == 2)
                  _buildSecurityTab(cardBg, cardBorder, textPrimary, textMuted, user)
                else
                  _buildWorkspacePlanTab(cardBg, cardBorder, textPrimary, textMuted, user),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLiveMetricCards(
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
    UserProfile? user,
  ) {
    final conn = ConnectivityService.instance;
    final tokenCount = _loading ? '…' : '${_tokens.length}';
    final providerCount = _loading ? '…' : '$_availableProviderCount/${_providers.length}';
    final twoFactor = user?.twoFactorEnabled == true;
    final verified = user?.isEmailVerified == true;
    final securityLabel = twoFactor && verified ? 'Strong' : (twoFactor || verified ? 'Partial' : 'Basic');

    return Column(
      children: [
        Row(
          children: [
            Expanded(
              child: _statCard(
                'ENVIRONMENT',
                ApiConfig.currentEnvironment.name.toUpperCase(),
                conn.isOnline ? 'Online' : 'Offline',
                conn.isOnline ? AppTheme.accentEmerald : Colors.amber,
                cardBg,
                cardBorder,
                textPrimary,
                textMuted,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _statCard(
                'ACTIVE API TOKENS',
                tokenCount,
                'Issued to user',
                _blue,
                cardBg,
                cardBorder,
                textPrimary,
                textMuted,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: _statCard(
                'LIVE AI PROVIDERS',
                providerCount,
                _availableProviderCount > 0 ? 'Configured' : 'Unchecked',
                AppTheme.accentCyan,
                cardBg,
                cardBorder,
                textPrimary,
                textMuted,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _statCard(
                'ACCOUNT SECURITY',
                securityLabel,
                twoFactor ? '2FA On' : 'Enable 2FA',
                twoFactor ? AppTheme.accentEmerald : Colors.amber,
                cardBg,
                cardBorder,
                textPrimary,
                textMuted,
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _statCard(
    String label,
    String value,
    String badge,
    Color badgeColor,
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
  ) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: textMuted)),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: textPrimary),
                ),
              ),
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: badgeColor.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  badge,
                  style: TextStyle(color: badgeColor, fontSize: 9.5, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildGeneralTab(
    bool isDark,
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: cardBg,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: cardBorder),
          ),
          child: Row(
            children: [
              const Icon(Icons.dns_rounded, color: _blue, size: 22),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Backend & Environment',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5, color: textPrimary)),
                    Text(
                      ApiConfig.webApiBaseUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: textMuted, fontSize: 11.5),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: _blue),
                onPressed: () {
                  Navigator.of(context)
                      .push(MaterialPageRoute<void>(builder: (_) => const ApiSettingsScreen()))
                      .then((_) => _loadAll());
                },
                child: const Text('Configure', style: TextStyle(fontSize: 11.5)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        Text('Appearance', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: textPrimary)),
        const SizedBox(height: 10),
        Row(
          children: [
            _themePill('Light', Icons.light_mode_rounded, 0, isDark, cardBg, cardBorder),
            const SizedBox(width: 8),
            _themePill('Dark', Icons.dark_mode_rounded, 1, isDark, cardBg, cardBorder),
            const SizedBox(width: 8),
            _themePill('System', Icons.brightness_auto_rounded, 2, isDark, cardBg, cardBorder),
          ],
        ),
        const SizedBox(height: 16),

        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: cardBg,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: cardBorder),
          ),
          child: Column(
            children: [
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Workspace Alerts', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: textPrimary)),
                subtitle: Text('Show activity updates for workflows, agents, and files.', style: TextStyle(fontSize: 11, color: textMuted)),
                value: _notifications,
                activeThumbColor: _blue,
                onChanged: (v) async {
                  setState(() => _notifications = v);
                  await PreferencesService.instance.setNotificationsEnabled(v);
                },
              ),
              Divider(height: 12, color: cardBorder),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Biometric Unlock', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: textPrimary)),
                subtitle: Text(
                  _biometricSupported
                      ? 'Unlock saved session using fingerprint or Face ID.'
                      : 'Biometric hardware not reported on this device.',
                  style: TextStyle(fontSize: 11, color: textMuted),
                ),
                value: _biometric,
                activeThumbColor: _blue,
                onChanged: _onBiometricChanged,
              ),
              Divider(height: 12, color: cardBorder),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('On-Device Reference Engine Preference',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: textPrimary)),
                subtitle: Text('Enable quick switching to offline deterministic templates.', style: TextStyle(fontSize: 11, color: textMuted)),
                value: _hardwareAccel,
                activeThumbColor: _blue,
                onChanged: (v) async {
                  setState(() => _hardwareAccel = v);
                  await PreferencesService.instance.setHardwareAccelEnabled(v);
                },
              ),
              Divider(height: 12, color: cardBorder),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.fact_check_outlined, color: _blue),
                title: const Text('Offline vs. Connected Capabilities', style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                subtitle: Text('Inspect which features run locally vs. require backend connectivity.', style: TextStyle(fontSize: 11, color: textMuted)),
                onTap: () => OfflineMatrixSheet.show(context),
              ),
              Divider(height: 12, color: cardBorder),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.memory_rounded, color: Color(0xffc026d3)),
                title: const Text('Snapdragon AI Lab & Hybrid Engine', style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                subtitle: Text('Probe Hexagon NPU readiness, test hybrid routing, PII redaction, and run local CPU benchmarks.', style: TextStyle(fontSize: 11, color: textMuted)),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const SnapdragonLabScreen()),
                ),
              ),
              Divider(height: 12, color: cardBorder),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.menu_book_rounded, color: _blue),
                title: const Text('Platform Guide & Onboarding', style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const HowToUseScreen()),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _themePill(
    String label,
    IconData icon,
    int idx,
    bool isDark,
    Color cardBg,
    Color cardBorder,
  ) {
    final isSelected = _currentThemeIndex == idx;
    return Expanded(
      child: InkWell(
        onTap: () => _setTheme(idx),
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            color: isSelected ? _blue.withValues(alpha: 0.15) : cardBg,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: isSelected ? _blue : cardBorder, width: isSelected ? 1.5 : 1),
          ),
          child: Column(
            children: [
              Icon(icon, size: 18, color: isSelected ? _blue : (isDark ? Colors.white70 : Colors.black54)),
              const SizedBox(height: 4),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                  color: isSelected ? _blue : (isDark ? Colors.white : const Color(0xff0f172a)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildAiModelsTab(
    Color cardBg,
    Color cardBorder,
    Color innerBg,
    Color textPrimary,
    Color textMuted,
  ) {
    if (_loading && _providers.isEmpty) {
      return const NexusLoadingState(message: 'Loading registered AI providers...');
    }
    if (_providers.isEmpty) {
      return NexusEmptyState(
        icon: Icons.model_training_rounded,
        title: 'Provider catalog unavailable',
        description: 'Connect to NEXUS backend to inspect active Gemini, OpenAI, Anthropic, and Ollama providers.',
        actionLabel: 'Retry',
        onAction: _loadAll,
      );
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Live Provider Registry', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.bold, color: textPrimary)),
          const SizedBox(height: 10),
          ..._providers.map((p) {
            final name = (p['name'] ?? p['id'] ?? 'Provider').toString();
            final available = p['available'] == true;
            final models = (p['models'] as List? ?? const []);
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: innerBg,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: cardBorder),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(name, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: textPrimary)),
                        Text(
                          '${models.length} model(s) registered',
                          style: TextStyle(fontSize: 11, color: textMuted),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: (available ? AppTheme.accentEmerald : Colors.amber).withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      available ? 'AVAILABLE' : 'UNCONFIGURED',
                      style: TextStyle(
                        color: available ? AppTheme.accentEmerald : Colors.amber,
                        fontSize: 9.5,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _buildSecurityTab(
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
    UserProfile? user,
  ) {
    final twoFa = user?.twoFactorEnabled == true;
    final verified = user?.isEmailVerified == true;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Account Security & Sessions', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.bold, color: textPrimary)),
          const SizedBox(height: 12),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              verified ? Icons.mark_email_read_rounded : Icons.mark_email_unread_outlined,
              color: verified ? AppTheme.accentEmerald : Colors.amber,
            ),
            title: Text(verified ? 'Email Verified' : 'Email Unverified', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
            subtitle: Text(user?.email ?? 'Not signed in', style: TextStyle(fontSize: 11.5, color: textMuted)),
            trailing: verified
                ? null
                : TextButton(
                    onPressed: () => Navigator.of(context).pushNamed(AppRoutes.verifyEmail),
                    child: const Text('Verify'),
                  ),
          ),
          Divider(height: 12, color: cardBorder),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              twoFa ? Icons.verified_user_rounded : Icons.shield_outlined,
              color: twoFa ? AppTheme.accentEmerald : Colors.amber,
            ),
            title: Text('Two-Factor OTP: ${twoFa ? "Enabled" : "Disabled"}',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
            subtitle: Text('Role: ${(user?.role ?? 'MEMBER').toUpperCase()} · Server-enforced RBAC',
                style: TextStyle(fontSize: 11.5, color: textMuted)),
            trailing: OutlinedButton(
              onPressed: () async {
                final req = await AuthService.instance.requestOtp();
                if (!mounted) return;
                if (req.success) {
                  Navigator.of(context).pushNamed(
                    AppRoutes.otp,
                    arguments: {'enableTwoFactor': true, 'email': user?.email},
                  );
                } else {
                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(req.message)));
                }
              },
              child: Text(twoFa ? 'Verify OTP' : 'Enable 2FA'),
            ),
          ),
          Divider(height: 20, color: cardBorder),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: const Color(0xffef4444)),
                onPressed: () async {
                  await AuthService.instance.signOut(allSessions: false);
                  if (!mounted) return;
                  Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.login, (r) => false);
                },
                icon: const Icon(Icons.logout_rounded, size: 17),
                label: const Text('Sign Out'),
              ),
              OutlinedButton.icon(
                onPressed: () async {
                  await AuthService.instance.signOut(allSessions: true);
                  if (!mounted) return;
                  Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.login, (r) => false);
                },
                icon: const Icon(Icons.devices_other_rounded, size: 17),
                label: const Text('Sign Out All Devices'),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildWorkspacePlanTab(
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
    UserProfile? user,
  ) {
    final plan = (user?.orgPlan ?? 'STARTER').toUpperCase();
    final tokens = _usage?.totalTokens.current.toInt() ?? 0;
    final reqs = _usage?.aiRequests.current.toInt() ?? 0;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            children: [
              Text(
                user?.orgName ?? 'Workspace',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: textPrimary),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: _blue.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  '$plan PLAN',
                  style: const TextStyle(color: _blue, fontSize: 10, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            _usage == null
                ? 'Live 30-day consumption unavailable (connect to backend to view usage).'
                : '30-Day Recorded Usage: $reqs AI requests · $tokens tokens (\$${_usage!.estimatedCostUsd.current.toDouble().toStringAsFixed(4)} est.)',
            style: TextStyle(fontSize: 12.5, color: textMuted, height: 1.4),
          ),
        ],
      ),
    );
  }
}
