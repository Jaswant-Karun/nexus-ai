import 'package:flutter/material.dart';
import '../../config/routes.dart';
import '../../services/auth_service.dart';

class OtpScreen extends StatefulWidget {
  final String? challengeToken;
  final String? email;
  final bool enableTwoFactor;

  const OtpScreen({
    super.key,
    this.challengeToken,
    this.email,
    this.enableTwoFactor = false,
  });

  @override
  State<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends State<OtpScreen> {
  final _codeController = TextEditingController();
  bool _verifying = false;
  bool _resending = false;
  String? _error;
  String? _info;

  static const _blue = Color(0xff4f52ea);

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _verify(String? routeChallenge, bool routeEnableTwoFactor) async {
    final code = _codeController.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _error = 'Enter the 6-digit numeric verification code.');
      return;
    }

    setState(() {
      _verifying = true;
      _error = null;
      _info = null;
    });

    final result = await AuthService.instance.verifyOtp(
      code: code,
      challengeToken: routeChallenge,
      enableTwoFactor: routeEnableTwoFactor,
    );

    if (!mounted) return;
    setState(() => _verifying = false);

    if (result.success) {
      if (routeEnableTwoFactor && routeChallenge == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Two-factor authentication enabled.')),
        );
        Navigator.of(context).pop(true);
      } else {
        Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.dashboard, (r) => false);
      }
    } else {
      setState(() => _error = result.message);
    }
  }

  Future<void> _resend(String? routeChallenge) async {
    setState(() {
      _resending = true;
      _error = null;
      _info = null;
    });

    final result = await AuthService.instance.requestOtp(challengeToken: routeChallenge);
    if (!mounted) return;
    setState(() => _resending = false);

    if (result.success) {
      setState(() => _info = result.message);
    } else {
      setState(() => _error = result.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final args = ModalRoute.of(context)?.settings.arguments as Map<String, dynamic>?;
    final routeChallenge = widget.challengeToken ?? args?['challengeToken']?.toString();
    final routeEmail = widget.email ?? args?['email']?.toString();
    final routeEnable2fa = widget.enableTwoFactor || (args?['enableTwoFactor'] == true);

    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);

    return Scaffold(
      appBar: AppBar(title: const Text('Two-Factor Verification')),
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
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Icon(Icons.verified_user_rounded, size: 44, color: _blue),
                    const SizedBox(height: 14),
                    const Text(
                      'Enter Verification Code',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      routeEmail != null && routeEmail.isNotEmpty
                          ? 'Enter the 6-digit OTP code sent to $routeEmail (expires in 10 minutes).'
                          : 'Enter the 6-digit OTP code sent to your account email.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: isDark ? Colors.white70 : Colors.black54),
                    ),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _codeController,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 24, fontWeight: FontWeight.bold, letterSpacing: 8),
                      decoration: const InputDecoration(
                        labelText: '6-Digit OTP',
                        counterText: '',
                        hintText: '000000',
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xffef4444).withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.3)),
                        ),
                        child: Text(_error!, style: const TextStyle(color: Color(0xffef4444), fontSize: 12.5)),
                      ),
                    ],
                    if (_info != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xff10b981).withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xff10b981).withValues(alpha: 0.3)),
                        ),
                        child: Text(_info!, style: const TextStyle(color: Color(0xff10b981), fontSize: 12.5)),
                      ),
                    ],
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: _blue,
                        padding: const EdgeInsets.symmetric(vertical: 15),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: _verifying ? null : () => _verify(routeChallenge, routeEnable2fa),
                      child: _verifying
                          ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                          : const Text('Verify & Continue', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
                    ),
                    const SizedBox(height: 10),
                    TextButton.icon(
                      onPressed: _resending ? null : () => _resend(routeChallenge),
                      icon: const Icon(Icons.refresh_rounded, size: 18),
                      label: Text(_resending ? 'Sending OTP...' : 'Resend OTP Code'),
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
