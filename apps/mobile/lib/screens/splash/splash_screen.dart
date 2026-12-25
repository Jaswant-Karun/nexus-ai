import 'package:flutter/material.dart';

import '../../config/routes.dart';
import '../../services/auth_service.dart';
import '../../services/connectivity_service.dart';
import '../../services/deep_link_service.dart';
import '../../services/preferences_service.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() {
    super.initState();
    _navigateToNext();
  }

  Future<void> _navigateToNext() async {
    final results = await Future.wait([
      AuthService.instance.restoreSession(),
      PreferencesService.instance.isOnboardingCompleted(),
      DeepLinkService.instance.consumeInitialLink(),
      ConnectivityService.instance.probe(),
      Future<void>.delayed(const Duration(milliseconds: 650)),
    ]);

    final restored = results[0] as bool;
    final onboardingDone = results[1] as bool;
    final initialLink = results[2] as String?;

    if (!mounted) return;

    if (initialLink != null && initialLink.isNotEmpty) {
      final handled = await DeepLinkService.instance.handleIncomingUriString(initialLink);
      if (handled) return;
    }

    if (restored) {
      Navigator.of(context).pushReplacementNamed(AppRoutes.dashboard);
    } else if (onboardingDone) {
      Navigator.of(context).pushReplacementNamed(AppRoutes.login);
    } else {
      Navigator.of(context).pushReplacementNamed(AppRoutes.onboarding);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0xff1f4ed8), Color(0xff7c3aed)],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 108,
                    height: 108,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(28),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.3),
                          blurRadius: 24,
                          offset: const Offset(0, 10),
                        ),
                      ],
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(28),
                      child: Image.asset(
                        'assets/icons/app_icon.png',
                        fit: BoxFit.cover,
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  const Text(
                    'NEXUS AI',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 30,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.6,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Adaptive Multi-Agent Intelligence Engine',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: Color(0xffdfe8ff),
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 24),
                  const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.2,
                      color: Colors.white70,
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
}
