import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../config/routes.dart';
import 'auth_service.dart';

class ParsedDeepLink {
  final String routeName;
  final Map<String, dynamic>? arguments;
  final bool requiresAuth;

  const ParsedDeepLink({
    required this.routeName,
    this.arguments,
    this.requiresAuth = true,
  });
}

class DeepLinkService {
  DeepLinkService._();
  static final DeepLinkService instance = DeepLinkService._();

  static const MethodChannel _channel = MethodChannel('com.nexus.ai/deep_links');

  GlobalKey<NavigatorState>? _navigatorKey;
  ParsedDeepLink? _pendingLink;
  bool _initialized = false;

  ParsedDeepLink? get pendingLink => _pendingLink;

  void attachNavigator(GlobalKey<NavigatorState> key) {
    _navigatorKey = key;
    if (_initialized) return;
    _initialized = true;

    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onDeepLink' && call.arguments is String) {
        await handleIncomingUriString(call.arguments as String);
      }
    });
  }

  Future<String?> consumeInitialLink() async {
    if (kIsWeb) return null;
    try {
      return await _channel.invokeMethod<String>('getInitialLink');
    } on MissingPluginException {
      return null;
    } catch (_) {
      return null;
    }
  }

  static ParsedDeepLink? parseUri(Uri uri) {
    final segments = <String>[
      if (uri.scheme == 'nexusai' && uri.host.isNotEmpty) uri.host,
      ...uri.pathSegments.where((s) => s.isNotEmpty),
    ];

    if (segments.isEmpty) return null;
    final head = segments.first.toLowerCase();
    final tail = segments.length > 1 ? segments[1] : null;
    final qp = uri.queryParameters;

    switch (head) {
      case 'reset-password':
        return ParsedDeepLink(
          routeName: AppRoutes.resetPassword,
          requiresAuth: false,
          arguments: {
            if ((qp['token'] ?? '').isNotEmpty) 'token': qp['token'],
          },
        );
      case 'verify-email':
        return ParsedDeepLink(
          routeName: AppRoutes.verifyEmail,
          requiresAuth: false,
          arguments: {
            if ((qp['token'] ?? '').isNotEmpty) 'token': qp['token'],
          },
        );
      case 'login':
        return const ParsedDeepLink(routeName: AppRoutes.login, requiresAuth: false);
      case 'register':
        return const ParsedDeepLink(routeName: AppRoutes.register, requiresAuth: false);
      case 'chat':
        return ParsedDeepLink(
          routeName: AppRoutes.chat,
          arguments: {if (tail != null && tail.isNotEmpty) 'conversationId': tail},
        );
      case 'projects':
        if (tail != null && tail.isNotEmpty) {
          return ParsedDeepLink(
            routeName: AppRoutes.projectDetails,
            arguments: {'projectId': tail},
          );
        }
        return const ParsedDeepLink(routeName: AppRoutes.projects);
      case 'workflows':
        if (tail != null && tail.isNotEmpty) {
          return ParsedDeepLink(
            routeName: AppRoutes.workflowExecution,
            arguments: {'executionId': tail},
          );
        }
        return const ParsedDeepLink(routeName: AppRoutes.workflows);
      case 'reports':
        if (tail != null && tail.isNotEmpty) {
          return ParsedDeepLink(
            routeName: AppRoutes.reportDetails,
            arguments: {'reportId': tail},
          );
        }
        return const ParsedDeepLink(routeName: AppRoutes.reports);
      case 'knowledge':
        return const ParsedDeepLink(routeName: AppRoutes.knowledge);
      case 'memory':
        return const ParsedDeepLink(routeName: AppRoutes.memory);
      case 'search':
        return const ParsedDeepLink(routeName: AppRoutes.search);
      case 'notifications':
        return const ParsedDeepLink(routeName: AppRoutes.notifications);
      case 'analytics':
        return const ParsedDeepLink(routeName: AppRoutes.analytics);
      case 'tokens':
        return const ParsedDeepLink(routeName: AppRoutes.tokens);
      case 'settings':
        return const ParsedDeepLink(routeName: AppRoutes.settings);
      case 'dashboard':
        return const ParsedDeepLink(routeName: AppRoutes.dashboard);
      default:
        return null;
    }
  }

  Future<bool> handleIncomingUriString(String raw) async {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null) return false;
    final parsed = parseUri(uri);
    if (parsed == null) return false;

    final nav = _navigatorKey?.currentState;
    if (parsed.requiresAuth && !AuthService.instance.isAuthenticated) {
      _pendingLink = parsed;
      nav?.pushNamedAndRemoveUntil(AppRoutes.login, (r) => false);
      return true;
    }

    nav?.pushNamed(parsed.routeName, arguments: parsed.arguments);
    return true;
  }

  ParsedDeepLink? takePendingLink() {
    final p = _pendingLink;
    _pendingLink = null;
    return p;
  }
}
