import 'package:flutter/material.dart';
import '../../config/routes.dart';
import '../../services/auth_service.dart';
import '../../theme/app_theme.dart';

class VerifyEmailScreen extends StatefulWidget {
  final String? initialToken;

  const VerifyEmailScreen({super.key, this.initialToken});

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> {
  late final TextEditingController _tokenCtrl;
  bool _verifying = false;
  bool _resending = false;
  bool _verified = false;
  String? _error;
  String? _info;

  @override
  void initState() {
    super.initState();
    _tokenCtrl = TextEditingController(text: widget.initialToken ?? '');
    if ((widget.initialToken ?? '').trim().isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _verify());
    }
  }

  @override
  void dispose() {
    _tokenCtrl.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    final token = _tokenCtrl.text.trim();
    if (token.isEmpty) {
      setState(() => _error = 'Enter your verification token or paste the link token.');
      return;
    }
    setState(() {
      _verifying = true;
      _error = null;
      _info = null;
    });
    final res = await AuthService.instance.verifyEmail(token);
    if (!mounted) return;
    setState(() {
      _verifying = false;
      if (res.success) {
        _verified = true;
        _info = res.message;
      } else {
        _error = res.message;
      }
    });
  }

  Future<void> _resend() async {
    setState(() {
      _resending = true;
      _error = null;
      _info = null;
    });
    final res = await AuthService.instance.resendVerificationEmail();
    if (!mounted) return;
    setState(() {
      _resending = false;
      if (res.success) {
        _info = res.message;
      } else {
        _error = res.message;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final args = ModalRoute.of(context)?.settings.arguments as Map<String, dynamic>?;
    final argToken = args?['token']?.toString();
    if (_tokenCtrl.text.isEmpty && argToken != null && argToken.isNotEmpty) {
      _tokenCtrl.text = argToken;
    }

    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);

    return Scaffold(
      appBar: AppBar(title: const Text('Verify Email')),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: cardBorder),
                ),
                child: _verified
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Icon(Icons.mark_email_read_rounded,
                              size: 48, color: AppTheme.accentEmerald),
                          const SizedBox(height: 12),
                          const Text(
                            'Email Verified',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            _info ?? 'Your workspace email is now verified.',
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 13),
                          ),
                          const SizedBox(height: 18),
                          FilledButton(
                            onPressed: () {
                              Navigator.of(context).pushNamedAndRemoveUntil(
                                AuthService.instance.isAuthenticated
                                    ? AppRoutes.dashboard
                                    : AppRoutes.login,
                                (r) => false,
                              );
                            },
                            child: Text(AuthService.instance.isAuthenticated
                                ? 'Go to Dashboard'
                                : 'Continue to Sign In'),
                          ),
                        ],
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Icon(Icons.mark_email_unread_outlined,
                              size: 44, color: AppTheme.primary),
                          const SizedBox(height: 12),
                          const Text(
                            'Confirm your email address',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Open your verification link or paste the token received in your inbox.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 12.5,
                              color: isDark ? const Color(0xff94a3b8) : const Color(0xff64748b),
                            ),
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _tokenCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Verification Token',
                              prefixIcon: Icon(Icons.key_rounded, size: 19),
                            ),
                          ),
                          if (_error != null) ...[
                            const SizedBox(height: 10),
                            Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                          ],
                          if (_info != null) ...[
                            const SizedBox(height: 10),
                            Text(_info!, style: const TextStyle(color: AppTheme.accentEmerald, fontSize: 12)),
                          ],
                          const SizedBox(height: 16),
                          FilledButton(
                            onPressed: _verifying ? null : _verify,
                            child: _verifying
                                ? const SizedBox(
                                    height: 18,
                                    width: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                  )
                                : const Text('Verify Email'),
                          ),
                          const SizedBox(height: 10),
                          if (AuthService.instance.isAuthenticated)
                            TextButton.icon(
                              onPressed: _resending ? null : _resend,
                              icon: const Icon(Icons.send_outlined, size: 16),
                              label: Text(_resending ? 'Sending...' : 'Resend Verification Email'),
                            ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
