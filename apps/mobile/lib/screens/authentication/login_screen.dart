import 'package:flutter/material.dart';
import '../../config/api_config.dart';
import '../../config/routes.dart';
import '../../services/auth_service.dart';
import '../../services/biometric_service.dart';
import '../../services/deep_link_service.dart';
import '../settings/api_settings.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;

  // Sign In controllers
  final _loginEmailController = TextEditingController();
  final _loginPasswordController = TextEditingController();
  bool _loginObscure = true;
  bool _isLoggingIn = false;
  bool _biometricSupported = false;
  String? _loginError;
  String _serverUrlPreview = ApiConfig.webApiBaseUrl;

  // Sign Up controllers
  final _signupNameController = TextEditingController();
  final _signupEmailController = TextEditingController();
  final _signupPasswordController = TextEditingController();
  final _signupOrgController = TextEditingController();
  bool _signupObscure = true;
  bool _isSigningUp = false;
  String? _signupError;

  static const _blue = Color(0xff4f52ea);

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    _initBiometrics();
    _loadServerUrl();
  }

  Future<void> _loadServerUrl() async {
    await ApiConfig.init();
    if (!mounted) return;
    setState(() => _serverUrlPreview = ApiConfig.webApiBaseUrl);
  }

  Future<void> _openServerSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const ApiSettingsScreen()),
    );
    if (!mounted) return;
    setState(() => _serverUrlPreview = ApiConfig.webApiBaseUrl);
  }

  Future<void> _enterOfflineMode() async {
    final candidateName = _signupNameController.text.trim();
    await AuthService.instance.enterOfflineMode(
      name: candidateName.isNotEmpty ? candidateName : 'On-Device User',
    );
    if (!mounted) return;
    Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.dashboard, (route) => false);
  }

  Future<void> _initBiometrics() async {
    final supported = await BiometricService.isDeviceSupported();
    final lastUser = await BiometricService.getLastUser();
    if (!mounted) return;
    setState(() {
      _biometricSupported = supported;
      if (lastUser != null && _loginEmailController.text.isEmpty) {
        _loginEmailController.text = lastUser;
      }
    });
  }

  void _navigateAfterAuth() {
    final pending = DeepLinkService.instance.takePendingLink();
    Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.dashboard, (route) => false);
    if (pending != null && pending.routeName != AppRoutes.dashboard) {
      Navigator.of(context).pushNamed(pending.routeName, arguments: pending.arguments);
    }
  }

  Future<void> _handleBiometricSignIn() async {
    setState(() {
      _isLoggingIn = true;
      _loginError = null;
    });
    final authResult = await BiometricService.authenticate(
      reason: 'Scan your fingerprint or face to sign in to NEXUS AI',
    );
    if (!mounted) return;

    if (!authResult.success) {
      setState(() {
        _isLoggingIn = false;
        _loginError = authResult.message;
      });
      return;
    }

    final sessionResult = await AuthService.instance.signInBiometric();
    if (!mounted) return;
    setState(() => _isLoggingIn = false);

    if (sessionResult.success) {
      _navigateAfterAuth();
    } else {
      setState(() => _loginError = sessionResult.message);
    }
  }

  @override
  void dispose() {
    _tabController.dispose();
    _loginEmailController.dispose();
    _loginPasswordController.dispose();
    _signupNameController.dispose();
    _signupEmailController.dispose();
    _signupPasswordController.dispose();
    _signupOrgController.dispose();
    super.dispose();
  }

  Future<void> _handleSignIn() async {
    final email = _loginEmailController.text.trim();
    final password = _loginPasswordController.text;

    if (email.isEmpty || password.isEmpty) {
      setState(() => _loginError = 'Please enter your email and password.');
      return;
    }

    setState(() {
      _isLoggingIn = true;
      _loginError = null;
    });

    final result = await AuthService.instance.signIn(email, password);
    if (!mounted) return;
    setState(() => _isLoggingIn = false);

    if (result.requires2fa && result.challengeToken != null) {
      Navigator.of(context).pushNamed(
        AppRoutes.otp,
        arguments: {
          'challengeToken': result.challengeToken,
          'email': email,
        },
      );
      return;
    }

    if (result.success) {
      _navigateAfterAuth();
    } else {
      setState(() => _loginError = result.message);
    }
  }

  Future<void> _handleSignUp() async {
    final name = _signupNameController.text.trim();
    final email = _signupEmailController.text.trim();
    final password = _signupPasswordController.text;
    final org = _signupOrgController.text.trim();

    if (name.isEmpty || email.isEmpty || password.isEmpty) {
      setState(() => _signupError = 'Name, email, and password are required.');
      return;
    }
    if (password.length < 8) {
      setState(() => _signupError = 'Password must be at least 8 characters.');
      return;
    }

    setState(() {
      _isSigningUp = true;
      _signupError = null;
    });

    final result = await AuthService.instance.signUp(
      name: name,
      email: email,
      password: password,
      orgName: org,
    );
    if (!mounted) return;
    setState(() => _isSigningUp = false);

    if (result.success) {
      _navigateAfterAuth();
    } else {
      setState(() => _signupError = result.message);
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
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 68,
                      height: 68,
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(colors: [_blue, Color(0xff9333ea)]),
                        borderRadius: BorderRadius.circular(20),
                        boxShadow: [
                          BoxShadow(
                            color: _blue.withValues(alpha: 0.35),
                            blurRadius: 18,
                            offset: const Offset(0, 6),
                          ),
                        ],
                      ),
                      child: const Icon(Icons.bolt_rounded, size: 36, color: Colors.white),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'NEXUS AI',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, letterSpacing: 1.5, color: textPrimary),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Adaptive Multi-Agent Intelligence Engine',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 13, color: textMuted),
                  ),
                  const SizedBox(height: 24),

                  Container(
                    decoration: BoxDecoration(
                      color: isDark ? const Color(0xff1e293b).withValues(alpha: 0.5) : const Color(0xffe2e8f0),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    padding: const EdgeInsets.all(4),
                    child: TabBar(
                      controller: _tabController,
                      onTap: (_) => setState(() {}),
                      indicator: BoxDecoration(
                        color: cardBg,
                        borderRadius: BorderRadius.circular(11),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.08),
                            blurRadius: 6,
                          ),
                        ],
                      ),
                      indicatorSize: TabBarIndicatorSize.tab,
                      dividerColor: Colors.transparent,
                      labelColor: textPrimary,
                      unselectedLabelColor: textMuted,
                      labelStyle: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                      tabs: const [
                        Tab(text: 'Sign In'),
                        Tab(text: 'Create Account'),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),

                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: cardBg,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(color: cardBorder, width: 1.2),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: isDark ? 0.25 : 0.05),
                          blurRadius: 16,
                          offset: const Offset(0, 6),
                        ),
                      ],
                    ),
                    child: AnimatedBuilder(
                      animation: _tabController,
                      builder: (context, _) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            InkWell(
                              borderRadius: BorderRadius.circular(10),
                              onTap: _openServerSettings,
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                margin: const EdgeInsets.only(bottom: 14),
                                decoration: BoxDecoration(
                                  color: _blue.withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: _blue.withValues(alpha: 0.25)),
                                ),
                                child: Row(
                                  children: [
                                    const Icon(Icons.dns_rounded, size: 15, color: _blue),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        'Server: $_serverUrlPreview',
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(fontSize: 11.5, color: textMuted, fontWeight: FontWeight.w500),
                                      ),
                                    ),
                                    const Text(
                                      'Change',
                                      style: TextStyle(fontSize: 11.5, color: _blue, fontWeight: FontWeight.bold),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            _tabController.index == 0
                                ? _buildSignInTab()
                                : _buildSignUpTab(),
                          ],
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSignInTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _loginEmailController,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          decoration: const InputDecoration(
            labelText: 'Email Address',
            hintText: 'you@company.com',
            prefixIcon: Icon(Icons.mail_outline_rounded, size: 20),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _loginPasswordController,
          obscureText: _loginObscure,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _isLoggingIn ? null : _handleSignIn(),
          decoration: InputDecoration(
            labelText: 'Password',
            prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
            suffixIcon: IconButton(
              icon: Icon(_loginObscure ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 20),
              onPressed: () => setState(() => _loginObscure = !_loginObscure),
            ),
          ),
        ),
        const SizedBox(height: 4),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          spacing: 8,
          children: [
            TextButton(
              onPressed: () => Navigator.of(context).pushNamed(AppRoutes.verifyEmail),
              child: const Text('Verify email token', style: TextStyle(fontSize: 12)),
            ),
            TextButton(
              onPressed: () => Navigator.of(context).pushNamed(AppRoutes.forgotPassword),
              child: const Text('Forgot password?', style: TextStyle(fontSize: 12)),
            ),
          ],
        ),
        if (_loginError != null) ...[
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xffef4444).withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.3)),
            ),
            child: Text(_loginError!, style: const TextStyle(color: Color(0xffef4444), fontSize: 12.5)),
          ),
        ],
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: _blue,
            padding: const EdgeInsets.symmetric(vertical: 15),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: _isLoggingIn ? null : _handleSignIn,
          child: _isLoggingIn
              ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
              : const Text('Sign In to Nexus', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
        ),
        if (_biometricSupported) ...[
          const SizedBox(height: 12),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              padding: const EdgeInsets.symmetric(vertical: 13),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              side: BorderSide(color: _blue.withValues(alpha: 0.5)),
            ),
            onPressed: _isLoggingIn ? null : _handleBiometricSignIn,
            icon: const Icon(Icons.fingerprint_rounded, size: 20, color: _blue),
            label: const Text('Sign in with Biometrics', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
          ),
        ],
        const SizedBox(height: 10),
        TextButton.icon(
          onPressed: _openServerSettings,
          icon: const Icon(Icons.dns_outlined, size: 16),
          label: const Text('Server & Environment Settings', style: TextStyle(fontSize: 12)),
        ),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(vertical: 12),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: (_isLoggingIn || _isSigningUp) ? null : _enterOfflineMode,
          icon: const Icon(Icons.offline_bolt_outlined, size: 18),
          label: const Text(
            'Use On-Device Mode (No Laptop Needed)',
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }

  Widget _buildSignUpTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _signupNameController,
          textInputAction: TextInputAction.next,
          decoration: const InputDecoration(
            labelText: 'Full Name',
            prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _signupEmailController,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          decoration: const InputDecoration(
            labelText: 'Work Email',
            hintText: 'you@company.com',
            prefixIcon: Icon(Icons.mail_outline_rounded, size: 20),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _signupPasswordController,
          obscureText: _signupObscure,
          textInputAction: TextInputAction.next,
          decoration: InputDecoration(
            labelText: 'Create Password (min 8 chars)',
            prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
            suffixIcon: IconButton(
              icon: Icon(_signupObscure ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 20),
              onPressed: () => setState(() => _signupObscure = !_signupObscure),
            ),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _signupOrgController,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _isSigningUp ? null : _handleSignUp(),
          decoration: const InputDecoration(
            labelText: 'Organization / Company Name (Optional)',
            prefixIcon: Icon(Icons.business_rounded, size: 20),
          ),
        ),
        if (_signupError != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xffef4444).withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.3)),
            ),
            child: Text(_signupError!, style: const TextStyle(color: Color(0xffef4444), fontSize: 12.5)),
          ),
        ],
        const SizedBox(height: 16),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: _blue,
            padding: const EdgeInsets.symmetric(vertical: 15),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: _isSigningUp ? null : _handleSignUp,
          child: _isSigningUp
              ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
              : const Text('Create Nexus Account', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
        ),
        const SizedBox(height: 10),
        TextButton.icon(
          onPressed: _openServerSettings,
          icon: const Icon(Icons.dns_outlined, size: 16),
          label: const Text('Server & Environment Settings', style: TextStyle(fontSize: 12)),
        ),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(vertical: 12),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: (_isLoggingIn || _isSigningUp) ? null : _enterOfflineMode,
          icon: const Icon(Icons.offline_bolt_outlined, size: 18),
          label: const Text(
            'Use On-Device Mode (No Laptop Needed)',
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }
}
