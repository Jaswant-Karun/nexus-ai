import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../config/routes.dart';
import '../../services/auth_service.dart';
import '../../services/preferences_service.dart';
import '../../services/streak_service.dart';
import '../../utils/validators.dart';
import '../../widgets/nexus_state_views.dart';

class ProfileScreen extends StatefulWidget {
  final VoidCallback? onThemeToggle;
  final bool isDark;

  const ProfileScreen({super.key, this.onThemeToggle, this.isDark = false});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _titleController = TextEditingController();
  final _bioController = TextEditingController();
  final _copilotNameController = TextEditingController(text: 'NEXUS Companion');

  UserProfile? _profile;
  String _copilotTone = 'Technical & Concise';
  String _defaultModel = 'auto';
  int _selectedArchetype = 0;
  bool _loading = true;
  bool _saving = false;
  bool _saved = false;
  String? _error;

  static const _blue = Color(0xff4f52ea);

  final _archetypes = const [
    {'icon': '⚡', 'label': 'Architect', 'color': Color(0xff4f52ea)},
    {'icon': '🧠', 'label': 'Synthesizer', 'color': Color(0xff9333ea)},
    {'icon': '🌌', 'label': 'Quantum', 'color': Color(0xff06b6d4)},
    {'icon': '🛡️', 'label': 'Sentinel', 'color': Color(0xff10b981)},
    {'icon': '🔮', 'label': 'Strategist', 'color': Color(0xfff59e0b)},
    {'icon': '🚀', 'label': 'Pioneer', 'color': Color(0xffef4444)},
  ];

  @override
  void initState() {
    super.initState();
    _loadProfileAndPrefs();
  }

  Future<void> _loadProfileAndPrefs() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    final prefs = await PreferencesService.instance.getPersonaPrefs();
    final defaultModel = await PreferencesService.instance.getDefaultModel();
    final fetched = await AuthService.instance.fetchProfile();

    if (!mounted) return;
    final user = fetched ?? AuthService.instance.currentUser;

    setState(() {
      _profile = user;
      _nameController.text = user?.name ?? '';
      _emailController.text = user?.email ?? '';
      _selectedArchetype = (prefs['archetypeIndex'] as int?) ?? 0;
      _copilotNameController.text = (prefs['copilotName'] as String?) ?? 'NEXUS Companion';
      _copilotTone = (prefs['copilotTone'] as String?) ?? 'Technical & Concise';
      _titleController.text = (prefs['title'] as String?) ?? '';
      _bioController.text = (prefs['bio'] as String?) ?? '';
      _defaultModel = defaultModel;
      _loading = false;
    });
  }

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _titleController.dispose();
    _bioController.dispose();
    _copilotNameController.dispose();
    super.dispose();
  }

  void _copyUserId() {
    final id = _profile?.id ?? AuthService.instance.currentUser?.id ?? '';
    if (id.isEmpty) return;
    Clipboard.setData(ClipboardData(text: id));
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Copied workspace user ID to clipboard')),
    );
  }

  Future<void> _saveProfile() async {
    final nameErr = Validators.nonEmpty(_nameController.text, fieldName: 'Full name');
    final emailErr = Validators.email(_emailController.text);
    if (nameErr != null || emailErr != null) {
      setState(() => _error = nameErr ?? emailErr);
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });

    await PreferencesService.instance.savePersonaPrefs(
      archetypeIndex: _selectedArchetype,
      copilotName: _copilotNameController.text,
      copilotTone: _copilotTone,
      title: _titleController.text,
      bio: _bioController.text,
    );
    await PreferencesService.instance.setDefaultModel(_defaultModel);

    final res = await AuthService.instance.updateProfile(
      name: _nameController.text.trim(),
      email: _emailController.text.trim(),
    );

    if (!mounted) return;
    setState(() {
      _saving = false;
      if (res.success) {
        _saved = true;
        _profile = res.user ?? AuthService.instance.currentUser;
      } else {
        _error = res.message;
      }
    });

    if (res.success) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.message)),
      );
      Future.delayed(const Duration(seconds: 3), () {
        if (mounted) setState(() => _saved = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final innerFieldBg = isDark ? const Color(0xff070a12) : const Color(0xfff8fafc);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);
    final user = _profile ?? AuthService.instance.currentUser;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Workspace Profile', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'Copy User ID',
            icon: const Icon(Icons.copy_rounded, size: 19),
            onPressed: _copyUserId,
          ),
          IconButton(
            tooltip: 'Refresh Profile',
            icon: const Icon(Icons.refresh_rounded, size: 20),
            onPressed: _loadProfileAndPrefs,
          ),
          if (widget.onThemeToggle != null)
            IconButton(
              tooltip: 'Toggle Theme',
              icon: Icon(isDark ? Icons.light_mode_rounded : Icons.dark_mode_rounded),
              onPressed: widget.onThemeToggle,
            ),
        ],
      ),
      body: _loading && user == null
          ? const NexusLoadingState(message: 'Loading workspace profile...')
          : Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 600),
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 36),
                  children: [
                    const NexusConnectivityBanner(),
                    if (AuthService.instance.isOfflineOrUnauthenticated == false &&
                        user != null &&
                        !user.isEmailVerified) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.amber.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: Colors.amber.withValues(alpha: 0.4)),
                        ),
                        child: Wrap(
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 8,
                          children: [
                            const Text(
                              'Email address is not verified yet.',
                              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                            TextButton(
                              onPressed: () => Navigator.of(context).pushNamed(AppRoutes.verifyEmail),
                              child: const Text('Verify Now'),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),

                    // Identity Hero Card backed by real UserProfile
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(24),
                        gradient: const LinearGradient(
                          colors: [Color(0xff3737a7), Color(0xff4f52ea)],
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                        ),
                      ),
                      child: Column(
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 64,
                                height: 64,
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.2),
                                  shape: BoxShape.circle,
                                  border: Border.all(color: Colors.white, width: 2),
                                ),
                                child: Center(
                                  child: Text(
                                    _archetypes[_selectedArchetype]['icon'] as String,
                                    style: const TextStyle(fontSize: 30),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      children: [
                                        _heroBadge('ROLE: ${(user?.role ?? 'GUEST').toUpperCase()}'),
                                        _heroBadge(
                                          user?.twoFactorEnabled == true ? '2FA ENABLED' : '2FA OFF',
                                          accent: user?.twoFactorEnabled == true,
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Text(
                                      user?.name.isNotEmpty == true ? user!.name : 'Not Signed In',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 19,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                    Text(
                                      user?.orgName ?? 'NEXUS Organization',
                                      style: const TextStyle(color: Color(0xffc7d7fe), fontSize: 12),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          if (user != null && user.id.isNotEmpty) ...[
                            const SizedBox(height: 14),
                            InkWell(
                              onTap: _copyUserId,
                              borderRadius: BorderRadius.circular(12),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                decoration: BoxDecoration(
                                  color: Colors.black.withValues(alpha: 0.22),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Flexible(
                                      child: Text(
                                        'ID: ${user.id}',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 11,
                                          fontFamily: 'monospace',
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    const Text(
                                      'Tap to copy',
                                      style: TextStyle(color: Color(0xffc7d7fe), fontSize: 10.5),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 18),

                    // Live Workspace Resource Counts from PostgreSQL
                    Text(
                      'Your Workspace Footprint',
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: textPrimary),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        _countTile('Conversations', '${user?.conversationsCount ?? 0}', cardBg, cardBorder, textMuted),
                        const SizedBox(width: 10),
                        _countTile('Agents', '${user?.agentsCount ?? 0}', cardBg, cardBorder, textMuted),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        _countTile('Workflows', '${user?.workflowsCount ?? 0}', cardBg, cardBorder, textMuted),
                        const SizedBox(width: 10),
                        _countTile('Uploaded Files', '${user?.filesCount ?? 0}', cardBg, cardBorder, textMuted),
                      ],
                    ),
                    const SizedBox(height: 20),

                    // 30-Day Activity Streak Heatmap (Local Habit Tracker)
                    ValueListenableBuilder<StreakData>(
                      valueListenable: StreakService.streakNotifier,
                      builder: (context, streak, _) {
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
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Flexible(
                                    child: Text(
                                      '30-Day Activity Streak (Local)',
                                      style: TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.bold,
                                        color: textPrimary,
                                      ),
                                    ),
                                  ),
                                  Text(
                                    '${streak.currentStreak}d (Best ${streak.bestStreak}d)',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: Color(0xff10b981),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 12),
                              GridView.builder(
                                shrinkWrap: true,
                                physics: const NeverScrollableScrollPhysics(),
                                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                                  crossAxisCount: 10,
                                  mainAxisSpacing: 5,
                                  crossAxisSpacing: 5,
                                  childAspectRatio: 1.2,
                                ),
                                itemCount: streak.past30Days.length,
                                itemBuilder: (context, i) {
                                  final point = streak.past30Days[i];
                                  final isToday = i == streak.past30Days.length - 1;
                                  final cellColor = isToday
                                      ? const Color(0xff10b981)
                                      : point.isActive
                                          ? _blue
                                          : (isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0));
                                  return Container(
                                    decoration: BoxDecoration(
                                      color: cellColor,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Center(
                                      child: Text(
                                        '${point.date.day}',
                                        style: TextStyle(
                                          fontSize: 9,
                                          fontWeight: FontWeight.bold,
                                          color: (point.isActive || isToday)
                                              ? Colors.white
                                              : const Color(0xff64748b),
                                        ),
                                      ),
                                    ),
                                  );
                                },
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 18),

                    // Archetype Selector (local preference)
                    const Text('Local Companion Archetype', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 10),
                    SizedBox(
                      height: 42,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        itemCount: _archetypes.length,
                        separatorBuilder: (_, __) => const SizedBox(width: 8),
                        itemBuilder: (context, idx) {
                          final isSelected = _selectedArchetype == idx;
                          final a = _archetypes[idx];
                          final c = a['color'] as Color;
                          return InkWell(
                            onTap: () => setState(() => _selectedArchetype = idx),
                            borderRadius: BorderRadius.circular(14),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                              decoration: BoxDecoration(
                                color: isSelected ? c.withValues(alpha: 0.15) : cardBg,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: isSelected ? c : cardBorder, width: isSelected ? 1.5 : 1),
                              ),
                              child: Row(
                                children: [
                                  Text(a['icon'] as String, style: const TextStyle(fontSize: 16)),
                                  const SizedBox(width: 6),
                                  Text(
                                    a['label'] as String,
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                                      color: isSelected ? c : textPrimary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 18),

                    // Account Form synced to PostgreSQL /api/profile
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: cardBg,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: cardBorder),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Account Information',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: textPrimary)),
                          const SizedBox(height: 14),
                          TextField(
                            controller: _nameController,
                            decoration: InputDecoration(
                              labelText: 'Full Name',
                              filled: true,
                              fillColor: innerFieldBg,
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _emailController,
                            keyboardType: TextInputType.emailAddress,
                            decoration: InputDecoration(
                              labelText: 'Email Address',
                              filled: true,
                              fillColor: innerFieldBg,
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _copilotNameController,
                            decoration: InputDecoration(
                              labelText: 'Companion Label (Local)',
                              filled: true,
                              fillColor: innerFieldBg,
                            ),
                          ),
                          const SizedBox(height: 12),
                          DropdownButtonFormField<String>(
                            initialValue: _copilotTone,
                            dropdownColor: cardBg,
                            decoration: InputDecoration(
                              labelText: 'Preferred Response Style (Local)',
                              filled: true,
                              fillColor: innerFieldBg,
                            ),
                            items: const [
                              DropdownMenuItem(value: 'Technical & Concise', child: Text('Technical & Concise')),
                              DropdownMenuItem(value: 'Visionary Architect', child: Text('Visionary Architect')),
                              DropdownMenuItem(value: 'Deep Analytical', child: Text('Deep Analytical')),
                            ],
                            onChanged: (v) {
                              if (v != null) setState(() => _copilotTone = v);
                            },
                          ),
                          if (_error != null) ...[
                            const SizedBox(height: 12),
                            Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12.5)),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),

                    FilledButton.icon(
                      onPressed: _saving ? null : _saveProfile,
                      icon: _saving
                          ? const SizedBox(
                              height: 18,
                              width: 18,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.save_rounded),
                      label: Text(_saved ? 'Saved to Workspace' : 'Save Profile'),
                      style: FilledButton.styleFrom(
                        backgroundColor: _blue,
                        minimumSize: const Size.fromHeight(50),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }

  Widget _heroBadge(String text, {bool accent = false}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: accent
            ? const Color(0xff10b981).withValues(alpha: 0.35)
            : Colors.white.withValues(alpha: 0.2),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        text,
        style: const TextStyle(color: Colors.white, fontSize: 9.5, fontWeight: FontWeight.bold),
      ),
    );
  }

  Widget _countTile(String label, String value, Color cardBg, Color cardBorder, Color textMuted) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: cardBg,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: cardBorder),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 11.5, color: textMuted)),
            const SizedBox(height: 4),
            Text(
              value,
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: _blue),
            ),
          ],
        ),
      ),
    );
  }
}

extension on AuthService {
  bool get isOfflineOrUnauthenticated => !isAuthenticated;
}
