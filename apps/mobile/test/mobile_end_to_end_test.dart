import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:nexus_mobile/config/api_config.dart';
import 'package:nexus_mobile/config/environment.dart';
import 'package:nexus_mobile/config/routes.dart';
import 'package:nexus_mobile/core/offline_capabilities.dart';
import 'package:nexus_mobile/models/notification.dart';
import 'package:nexus_mobile/screens/authentication/login_screen.dart';
import 'package:nexus_mobile/screens/authentication/verify_email_screen.dart';
import 'package:nexus_mobile/screens/notifications/notification_list.dart';
import 'package:nexus_mobile/screens/notifications/notification_settings.dart';
import 'package:nexus_mobile/screens/onboarding/onboarding_screen.dart';
import 'package:nexus_mobile/services/api_service.dart';
import 'package:nexus_mobile/services/auth_service.dart';
import 'package:nexus_mobile/services/chat_service.dart';
import 'package:nexus_mobile/services/connectivity_service.dart';
import 'package:nexus_mobile/services/deep_link_service.dart';
import 'package:nexus_mobile/services/file_transfer_service.dart';
import 'package:nexus_mobile/services/preferences_service.dart';
import 'package:nexus_mobile/theme/app_theme.dart';
import 'package:nexus_mobile/utils/validators.dart';
import 'package:nexus_mobile/widgets/nexus_state_views.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Centralized API Client & Refresh Lock', () {
    test('getBytes retries transient 503 and returns binary payload', () async {
      SharedPreferences.setMockInitialValues({});
      await ApiConfig.setEnvironment(NexusEnvironment.development, customBaseUrl: 'http://localhost:3000');

      var attempts = 0;
      final client = MockClient((req) async {
        attempts++;
        expect(req.headers['X-Request-Id'], startsWith('nxm_'));
        if (attempts == 1) {
          return http.Response('{"error":"busy"}', 503);
        }
        return http.Response.bytes(utf8.encode('%PDF-1.4\nmock-pdf'), 200);
      });

      final api = ApiService(client: client);
      final bytes = await api.getBytes('http://localhost:3000/api/reports/r1/export?format=pdf');
      expect(attempts, 2);
      expect(ascii.decode(bytes.take(8).toList()), '%PDF-1.4');
      expect(ConnectivityService.instance.isOnline, isTrue);
    });

    test('concurrent refreshSession calls collapse into single-flight HTTP refresh', () async {
      SharedPreferences.setMockInitialValues({});
      var refreshPosts = 0;
      final client = MockClient((req) async {
        if (req.url.path.endsWith('/api/auth/refresh')) {
          refreshPosts++;
          await Future<void>.delayed(const Duration(milliseconds: 25));
          return http.Response(
            jsonEncode({
              'success': true,
              'token': 'rotated_access_token',
              'refreshToken': 'rotated_refresh_token',
              'user': {
                'id': 'usr_1',
                'name': 'Mobile Tester',
                'email': 'tester@nexus.ai',
                'role': 'MEMBER',
                'orgName': 'Nexus Org',
              },
            }),
            200,
          );
        }
        return http.Response('{"error":"unexpected"}', 404);
      });

      final auth = AuthService(client: client);
      await auth.setTestingSession(
        accessToken: 'expired_access',
        refreshToken: 'valid_refresh_1',
        user: const UserProfile(
          id: 'usr_1',
          name: 'Mobile Tester',
          email: 'tester@nexus.ai',
          role: 'MEMBER',
          orgName: 'Nexus Org',
        ),
      );

      final results = await Future.wait([
        auth.refreshSession(),
        auth.refreshSession(),
        auth.refreshSession(),
      ]);

      expect(results, [true, true, true]);
      expect(refreshPosts, 1);
      expect(auth.token, 'rotated_access_token');
      expect(auth.refreshToken, 'rotated_refresh_token');
    });
  });

  group('Honest Offline Capabilities & Chat', () {
    test('online model throws explicit error when backend unreachable instead of faking answer', () async {
      SharedPreferences.setMockInitialValues({});
      final offlineClient = MockClient((_) async => throw const SocketException('Offline'));
      final chat = ChatService(client: offlineClient);

      await expectLater(
        chat.sendMessage(
          message: 'Summarize production KPIs',
          sessionId: 'sess-1',
          selectedModel: 'auto',
          forceOffline: false,
        ),
        throwsA(isA<ApiException>()),
      );
      chat.dispose();
    });

    test('explicit offline mode uses deterministic on-device reference templates', () async {
      final chat = ChatService();
      String? resolvedSource;
      final output = await chat.sendMessage(
        message: 'Write a Python function to reverse a linked list',
        sessionId: 'sess-2',
        selectedModel: 'NEXUS ML-Core',
        forceOffline: true,
        onSourceResolved: (s) => resolvedSource = s,
      );
      expect(resolvedSource, contains('On-Device'));
      expect(output, contains('def reverse_linked_list'));
      chat.dispose();
    });

    test('OfflineCapabilities clearly separates local vs network-required features', () {
      expect(OfflineCapabilities.offlineOnly, isNotEmpty);
      expect(OfflineCapabilities.networkRequired, isNotEmpty);
      expect(
        OfflineCapabilities.offlineOnly.every((e) => e.worksOffline),
        isTrue,
      );
      expect(
        OfflineCapabilities.networkRequired.every((e) => !e.worksOffline),
        isTrue,
      );
    });
  });

  group('Notifications, Preferences, Validators, Deep Links & File Export', () {
    test('NotificationModel parses backend payload cleanly', () {
      final item = NotificationModel.fromJson({
        'id': 'wf-12',
        'kind': 'workflow_completed',
        'category': 'workflow',
        'title': 'Workflow Completed: Daily Audit',
        'body': 'Status: active.',
        'read': false,
        'deepLink': 'nexusai://workflows/exec_12',
        'channelsDelivered': ['in_app', 'email'],
        'createdAt': '2026-12-25T10:00:00.000Z',
      });
      expect(item.id, 'wf-12');
      expect(item.kind, 'workflow_completed');
      expect(item.category, 'workflow');
      expect(item.deepLink, 'nexusai://workflows/exec_12');
      expect(item.channelsDelivered, containsAll(['in_app', 'email']));
      expect(item.read, isFalse);

      final prefs = NotificationPreferencesModel.fromJson({
        'inAppEnabled': true,
        'emailEnabled': false,
        'pushEnabled': true,
        'workflowCompleted': true,
        'workflowFailed': true,
        'documentProcessed': false,
      });
      expect(prefs.emailEnabled, isFalse);
      expect(prefs.documentProcessed, isFalse);
      expect(prefs.workflowCompleted, isTrue);
    });

    test('PreferencesService persists onboarding completion and model choices', () async {
      SharedPreferences.setMockInitialValues({});
      expect(await PreferencesService.instance.isOnboardingCompleted(), isFalse);
      await PreferencesService.instance.setOnboardingCompleted(true);
      expect(await PreferencesService.instance.isOnboardingCompleted(), isTrue);

      await PreferencesService.instance.setDefaultModel('gemini-2.5-flash');
      expect(await PreferencesService.instance.getDefaultModel(), 'gemini-2.5-flash');
    });

    test('DeepLinkService parses nexusai URIs accurately', () {
      final chat = DeepLinkService.parseUri(Uri.parse('nexusai://chat/conv_abc'));
      expect(chat?.routeName, AppRoutes.chat);
      expect(chat?.arguments?['conversationId'], 'conv_abc');
      expect(chat?.requiresAuth, isTrue);

      final verify = DeepLinkService.parseUri(Uri.parse('nexusai://verify-email?token=ev_999'));
      expect(verify?.routeName, AppRoutes.verifyEmail);
      expect(verify?.arguments?['token'], 'ev_999');
      expect(verify?.requiresAuth, isFalse);

      final wf = DeepLinkService.parseUri(Uri.parse('nexusai://workflows/exec_42'));
      expect(wf?.routeName, AppRoutes.workflowExecution);
      expect(wf?.arguments?['executionId'], 'exec_42');
    });

    test('Validators enforce email, password, and OTP format', () {
      expect(Validators.email('invalid'), isNotNull);
      expect(Validators.email('user@nexus.ai'), isNull);
      expect(Validators.password('short'), isNotNull);
      expect(Validators.password('SecurePass123!'), isNull);
      expect(Validators.otpCode('12ab'), isNotNull);
      expect(Validators.otpCode('654321'), isNull);
    });

    test('FileTransferService writes export file cleanly to disk', () async {
      final saved = await FileTransferService.instance.saveTextExport(
        filename: 'nexus_test_export.md',
        content: '# Test Report\nGenerated cleanly.',
      );
      expect(saved.saved, isTrue);
      expect(saved.location, isNotNull);
      final file = File(saved.location!);
      expect(await file.exists(), isTrue);
      await file.delete();
    });
  });

  group('Narrow Phone (320x568) Responsive & Accessible Rendering', () {
    Future<void> pumpNarrow(WidgetTester tester, Widget child) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: child,
        ),
      );
      await tester.pump();
    }

    testWidgets('OnboardingScreen renders without overflow on 320x568 phone', (tester) async {
      await pumpNarrow(tester, const OnboardingScreen());
      expect(find.text('Skip'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('LoginScreen renders without overflow on 320x568 phone', (tester) async {
      await pumpNarrow(tester, const LoginScreen());
      expect(find.text('Sign In'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('VerifyEmailScreen renders cleanly on narrow screens', (tester) async {
      await pumpNarrow(tester, const VerifyEmailScreen());
      expect(find.text('Confirm your email address'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('OfflineMatrixSheet renders offline vs connected sections cleanly', (tester) async {
      await pumpNarrow(tester, const Scaffold(body: OfflineMatrixSheet()));
      expect(find.text('Genuinely Available Offline'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Requires Live Backend Connection'),
        150,
        scrollable: find.byType(Scrollable),
      );
      expect(find.text('Requires Live Backend Connection'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('NotificationListScreen shows offline/error state without overflow', (tester) async {
      await pumpNarrow(tester, const NotificationListScreen());
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('Notifications'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('NotificationSettingsScreen renders cleanly on 320x568 phone', (tester) async {
      await pumpNarrow(tester, const NotificationSettingsScreen());
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('Notification Preferences'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
