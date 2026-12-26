import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:nexus_mobile/screens/authentication/login_screen.dart';
import 'package:nexus_mobile/screens/notifications/notification_list.dart';
import 'package:nexus_mobile/screens/notifications/notification_settings.dart';
import 'package:nexus_mobile/screens/onboarding/onboarding_screen.dart';
import 'package:nexus_mobile/screens/settings/snapdragon_lab_screen.dart';
import 'package:nexus_mobile/theme/app_theme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const viewports = <Size>[
    Size(320, 568),
    Size(360, 640),
    Size(375, 667),
    Size(390, 844),
    Size(430, 932),
    Size(768, 1024),
  ];

  Future<void> pumpAcrossViewports(
    WidgetTester tester,
    String label,
    Widget Function() builder,
  ) async {
    for (final size in viewports) {
      SharedPreferences.setMockInitialValues({});
      await tester.binding.setSurfaceSize(size);
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final errors = <FlutterErrorDetails>[];
      final oldHandler = FlutterError.onError;
      FlutterError.onError = (details) {
        errors.add(details);
      };

      try {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.darkTheme,
            home: builder(),
          ),
        );
        await tester.pump(const Duration(milliseconds: 200));
      } finally {
        FlutterError.onError = oldHandler;
      }

      final overflowErrors = errors
          .where((e) => e.exceptionAsString().contains('overflowed'))
          .map((e) => e.exceptionAsString())
          .toList();
      expect(
        overflowErrors,
        isEmpty,
        reason: '$label overflowed at ${size.width}x${size.height}: $overflowErrors',
      );
    }
  }

  group('Multi-Viewport Responsive & Accessibility Verification', () {
    testWidgets('LoginScreen renders without overflow from 320px to 768px tablet', (tester) async {
      await pumpAcrossViewports(tester, 'LoginScreen', () => const LoginScreen());
      expect(find.byType(TextField), findsWidgets);
    });

    testWidgets('OnboardingScreen renders without overflow from 320px to 768px tablet', (tester) async {
      await pumpAcrossViewports(tester, 'OnboardingScreen', () => const OnboardingScreen());
    });

    testWidgets('NotificationListScreen renders without overflow from 320px to 768px tablet', (tester) async {
      await pumpAcrossViewports(tester, 'NotificationListScreen', () => const NotificationListScreen());
    });

    testWidgets('NotificationSettingsScreen renders without overflow from 320px to 768px tablet', (tester) async {
      await pumpAcrossViewports(tester, 'NotificationSettingsScreen', () => const NotificationSettingsScreen());
    });

    testWidgets('SnapdragonLabScreen renders without overflow from 320px to 768px tablet', (tester) async {
      await pumpAcrossViewports(tester, 'SnapdragonLabScreen', () => const SnapdragonLabScreen());
    });
  });
}
