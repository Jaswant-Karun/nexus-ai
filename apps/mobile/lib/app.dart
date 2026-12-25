import 'package:flutter/material.dart';

import 'config/routes.dart';
import 'screens/analytics/analytics_dashboard.dart';
import 'screens/authentication/forgot_password.dart';
import 'screens/authentication/login_screen.dart';
import 'screens/authentication/otp_screen.dart';
import 'screens/authentication/register_screen.dart';
import 'screens/authentication/reset_password.dart';
import 'screens/authentication/verify_email_screen.dart';
import 'screens/chatbot/chat_screen_page.dart';
import 'screens/dashboard/dashboard_screen.dart';
import 'screens/guide/how_to_use_screen.dart';
import 'screens/knowledge/knowledge_graph_screen.dart';
import 'screens/knowledge/knowledge_screen.dart';
import 'screens/memory/memory_screen.dart';
import 'screens/notifications/notification_list.dart';
import 'screens/onboarding/onboarding_screen.dart';
import 'screens/profile/profile_screen.dart';
import 'screens/projects/project_details.dart';
import 'screens/projects/project_list_screen.dart';
import 'screens/reports/report_details.dart';
import 'screens/reports/report_list.dart';
import 'screens/search/search_research_screen.dart';
import 'screens/settings/settings_screen.dart';
import 'screens/settings/snapdragon_lab_screen.dart';
import 'screens/splash/splash_screen.dart';
import 'screens/tokens/token_screen.dart';
import 'screens/workflows/workflow_execution.dart';
import 'screens/workflows/workflow_list.dart';
import 'services/deep_link_service.dart';
import 'theme/app_theme.dart';

final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

class NexusApp extends StatefulWidget {
  const NexusApp({super.key});

  @override
  State<NexusApp> createState() => _NexusAppState();
}

class _NexusAppState extends State<NexusApp> {
  @override
  void initState() {
    super.initState();
    DeepLinkService.instance.attachNavigator(appNavigatorKey);
  }

  Route<dynamic>? _onGenerateRoute(RouteSettings settings) {
    final args = settings.arguments as Map<String, dynamic>?;
    switch (settings.name) {
      case AppRoutes.chat:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => ChatScreenPage(
            initialConversationId: args?['conversationId']?.toString(),
          ),
        );
      case AppRoutes.projects:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => const ProjectListScreen(),
        );
      case AppRoutes.projectDetails:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => ProjectDetailsScreen(
            projectId: args?['projectId']?.toString(),
          ),
        );
      case AppRoutes.reports:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => ReportListScreen(
            projectId: args?['projectId']?.toString(),
          ),
        );
      case AppRoutes.reportDetails:
        final reportId = args?['reportId']?.toString() ?? '';
        if (reportId.isEmpty) {
          return MaterialPageRoute<void>(
            settings: settings,
            builder: (_) => const ReportListScreen(),
          );
        }
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => ReportDetailsScreen(reportId: reportId),
        );
      case AppRoutes.workflowExecution:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => WorkflowExecutionScreen(
            executionId: args?['executionId']?.toString(),
          ),
        );
      case AppRoutes.verifyEmail:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => VerifyEmailScreen(
            initialToken: args?['token']?.toString(),
          ),
        );
      case AppRoutes.resetPassword:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => ResetPasswordScreen(
            initialToken: args?['token']?.toString(),
          ),
        );
      case AppRoutes.snapdragonLab:
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => const SnapdragonLabScreen(),
        );
      default:
        return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<ThemeMode>(
      valueListenable: themeNotifier,
      builder: (context, currentMode, _) {
        return MaterialApp(
          navigatorKey: appNavigatorKey,
          title: 'Nexus AI',
          debugShowCheckedModeBanner: false,
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: currentMode,
          initialRoute: AppRoutes.splash,
          onGenerateRoute: _onGenerateRoute,
          routes: {
            AppRoutes.splash: (_) => const SplashScreen(),
            AppRoutes.onboarding: (_) => const OnboardingScreen(),
            AppRoutes.login: (_) => const LoginScreen(),
            AppRoutes.register: (_) => const RegisterScreen(),
            AppRoutes.otp: (_) => const OtpScreen(),
            AppRoutes.forgotPassword: (_) => const ForgotPasswordScreen(),
            AppRoutes.dashboard: (_) => const DashboardScreen(),
            AppRoutes.profile: (_) => const ProfileScreen(),
            AppRoutes.settings: (_) => const SettingsScreen(),
            AppRoutes.notifications: (_) => const NotificationListScreen(),
            AppRoutes.analytics: (_) => const AnalyticsDashboardScreen(),
            AppRoutes.workflows: (_) => const WorkflowListScreen(),
            AppRoutes.knowledge: (_) => const KnowledgeScreen(),
            AppRoutes.memory: (_) => const MemoryScreen(),
            AppRoutes.knowledgeGraph: (_) => const KnowledgeGraphScreen(),
            AppRoutes.search: (_) => const SearchResearchScreen(),
            AppRoutes.howToUse: (_) => const HowToUseScreen(),
            AppRoutes.tokens: (_) => const TokenScreen(),
          },
        );
      },
    );
  }
}
