import 'dart:io' show Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'environment.dart';

class ApiConfig {
  const ApiConfig._();

  static const String _prefKeyHost = 'nexus_custom_server_host';
  static const String _prefKeyDevUrl = 'nexus_dev_base_url';
  static const String _prefKeyEnv = 'nexus_target_environment';
  static const String _prefKeyStagingUrl = 'nexus_staging_base_url';
  static const String _prefKeyProductionUrl = 'nexus_production_base_url';

  /// Android Emulator loopback host.
  static const String defaultEmulatorIp = '10.0.2.2';

  /// USB ADB reverse / local loopback host.
  static const String defaultLocalhost = 'localhost';

  static String get _fallbackDefaultHost {
    if (!kIsWeb && Platform.isAndroid) return defaultEmulatorIp;
    return defaultLocalhost;
  }

  static NexusEnvironment _environment = EnvironmentConfig.compileTimeEnvironment;
  static String _activeHost = defaultLocalhost;
  static String _devBaseUrl = '';
  static String _stagingBaseUrl = EnvironmentConfig.stagingBaseUrlDefine;
  static String _productionBaseUrl = EnvironmentConfig.productionBaseUrlDefine;
  static bool _initialized = false;

  /// Initialize persisted environment and host configuration.
  static Future<void> init() async {
    if (_initialized) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final savedEnv = prefs.getString(_prefKeyEnv);
      if (savedEnv != null && savedEnv.isNotEmpty) {
        _environment = EnvironmentConfig.parseEnvironment(savedEnv);
      }

      final savedDevUrl = prefs.getString(_prefKeyDevUrl);
      if (savedDevUrl != null && savedDevUrl.trim().isNotEmpty) {
        _devBaseUrl = _normalizeBaseUrl(savedDevUrl);
      }

      final savedStaging = prefs.getString(_prefKeyStagingUrl);
      if (savedStaging != null && savedStaging.trim().isNotEmpty) {
        _stagingBaseUrl = _normalizeBaseUrl(savedStaging);
      }

      final savedProd = prefs.getString(_prefKeyProductionUrl);
      if (savedProd != null && savedProd.trim().isNotEmpty) {
        _productionBaseUrl = _normalizeBaseUrl(savedProd);
      }

      final savedHost = prefs.getString(_prefKeyHost);
      if (savedHost != null && savedHost.trim().isNotEmpty) {
        _activeHost = _cleanHost(savedHost);
      } else {
        _activeHost = _fallbackDefaultHost;
      }
    } catch (_) {
      _activeHost = defaultLocalhost;
    } finally {
      _initialized = true;
    }
  }

  static NexusEnvironment get currentEnvironment => _environment;
  static String get currentHost => _activeHost;
  static String get devBaseUrl => _devBaseUrl;
  static String get stagingBaseUrl => _stagingBaseUrl;
  static String get productionBaseUrl => _productionBaseUrl;

  static Future<void> setEnvironment(
    NexusEnvironment env, {
    String? customBaseUrl,
  }) async {
    _environment = env;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefKeyEnv, env.name);
      if (customBaseUrl != null && customBaseUrl.trim().isNotEmpty) {
        final raw = customBaseUrl.trim();
        if (env == NexusEnvironment.staging) {
          final normalized = _normalizeBaseUrl(raw);
          _stagingBaseUrl = normalized;
          await prefs.setString(_prefKeyStagingUrl, normalized);
        } else if (env == NexusEnvironment.production) {
          final normalized = _normalizeBaseUrl(raw);
          _productionBaseUrl = normalized;
          await prefs.setString(_prefKeyProductionUrl, normalized);
        } else {
          await setHost(raw);
        }
      }
    } catch (_) {}
  }

  /// Sets and persists a custom server host, host:port, or full base URL.
  static Future<void> setHost(String host) async {
    final trimmed = host.trim();
    if (trimmed.isEmpty) return;

    final hasScheme = trimmed.startsWith('http://') || trimmed.startsWith('https://');
    final hasExplicitPort = !hasScheme && RegExp(r'^[^/:]+:\d+$').hasMatch(trimmed);

    if (hasScheme || hasExplicitPort) {
      final normalized = _normalizeBaseUrl(trimmed);
      final uri = Uri.tryParse(normalized);
      if (uri != null && uri.host.isNotEmpty) {
        if (_environment == NexusEnvironment.staging) {
          _stagingBaseUrl = normalized;
          try {
            final prefs = await SharedPreferences.getInstance();
            await prefs.setString(_prefKeyStagingUrl, _stagingBaseUrl);
          } catch (_) {}
          return;
        }
        if (_environment == NexusEnvironment.production) {
          _productionBaseUrl = normalized;
          try {
            final prefs = await SharedPreferences.getInstance();
            await prefs.setString(_prefKeyProductionUrl, _productionBaseUrl);
          } catch (_) {}
          return;
        }
        _devBaseUrl = normalized;
        _activeHost = uri.host;
        try {
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString(_prefKeyDevUrl, _devBaseUrl);
          await prefs.setString(_prefKeyHost, _activeHost);
        } catch (_) {}
        return;
      }
    }

    final cleaned = _cleanHost(trimmed);
    if (cleaned.isEmpty) return;
    _activeHost = cleaned;
    _devBaseUrl = '';
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefKeyHost, cleaned);
      await prefs.remove(_prefKeyDevUrl);
    } catch (_) {}
  }

  static bool isDomainHost(String host) {
    if (host.isEmpty || host == defaultLocalhost) return false;
    return host.contains('.') && !RegExp(r'^\d+\.\d+\.\d+\.\d+$').hasMatch(host);
  }

  static String _cleanHost(String raw) {
    var h = raw.trim();
    h = h.replaceAll('http://', '').replaceAll('https://', '');
    if (h.contains('/')) h = h.split('/').first;
    if (h.contains(':')) h = h.split(':').first;
    return h.trim().isEmpty ? _fallbackDefaultHost : h.trim();
  }

  static String _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    return isDomainHost(trimmed) ? 'https://$trimmed' : 'http://$trimmed:3000';
  }

  static String _envOverrideOr(String defineVal, String fallback) {
    if (defineVal.isNotEmpty) return defineVal.replaceAll(RegExp(r'/+$'), '');
    if (_environment == NexusEnvironment.staging && _stagingBaseUrl.isNotEmpty) {
      return _stagingBaseUrl;
    }
    if (_environment == NexusEnvironment.production && _productionBaseUrl.isNotEmpty) {
      return _productionBaseUrl;
    }
    if (_environment == NexusEnvironment.development && _devBaseUrl.isNotEmpty) {
      return _devBaseUrl;
    }
    return fallback;
  }

  // Canonical Service Base URLs
  static String get webApiBaseUrl {
    final fallback = isDomainHost(_activeHost) ? 'https://$_activeHost' : 'http://$_activeHost:3000';
    return _envOverrideOr(EnvironmentConfig.webUrlDefine, fallback);
  }

  static String get gatewayBaseUrl {
    final fallback = isDomainHost(_activeHost) ? 'https://$_activeHost' : 'http://$_activeHost:8080';
    return _envOverrideOr(EnvironmentConfig.gatewayUrlDefine, fallback);
  }

  static String get backendBaseUrl {
    final fallback = isDomainHost(_activeHost) ? 'https://$_activeHost' : 'http://$_activeHost:8000';
    return _envOverrideOr(EnvironmentConfig.apiUrlDefine, fallback);
  }

  static String get aiServiceBaseUrl {
    final fallback = isDomainHost(_activeHost) ? 'https://$_activeHost/api/ai' : 'http://$_activeHost:8001';
    return _envOverrideOr(EnvironmentConfig.aiUrlDefine, fallback);
  }

  static String get ollamaBaseUrl {
    if (EnvironmentConfig.ollamaUrlDefine.isNotEmpty) {
      return EnvironmentConfig.ollamaUrlDefine.replaceAll(RegExp(r'/+$'), '');
    }
    if (isDomainHost(_activeHost)) return 'https://$_activeHost';
    return 'http://$_activeHost:11434';
  }

  // Auth & Token endpoints (canonical Next.js Auth BFF)
  static String get loginUrl => '$webApiBaseUrl/api/auth/login';
  static String get registerUrl => '$webApiBaseUrl/api/auth/register';
  static String get refreshUrl => '$webApiBaseUrl/api/auth/refresh';
  static String get logoutUrl => '$webApiBaseUrl/api/auth/logout';
  static String get meUrl => '$webApiBaseUrl/api/auth/me';
  static String get forgotPasswordUrl => '$webApiBaseUrl/api/auth/forgot-password';
  static String get resetPasswordUrl => '$webApiBaseUrl/api/auth/reset-password';
  static String get otpRequestUrl => '$webApiBaseUrl/api/auth/otp/request';
  static String get otpVerifyUrl => '$webApiBaseUrl/api/auth/otp/verify';
  static String get verifyEmailUrl => '$webApiBaseUrl/api/auth/verify-email';
  static String get tokensUrl => '$webApiBaseUrl/api/tokens';
  static String get backendTokensUrl => '$gatewayBaseUrl/api/v1/tokens';

  // AI, Agents, Models & Orchestration endpoints (via Gateway / Web BFF)
  static String get webHealthUrl => '$webApiBaseUrl/api/health';
  static String get gatewayHealthUrl => '$gatewayBaseUrl/health';
  static String get backendHealthUrl => '$backendBaseUrl/v1/health';
  static String get modelsListUrl => '$backendBaseUrl/v1/models';
  static String get modelsCatalogUrl => '$webApiBaseUrl/api/models';
  static String get aiModelsCatalogUrl => '$aiServiceBaseUrl/api/v1/models';
  static String get gatewayAgentsListUrl => '$gatewayBaseUrl/api/v1/agents';
  static String get gatewayAgentsRegistryUrl => '$gatewayBaseUrl/api/v1/agents/registry';
  static String get gatewayAgentsRunUrl => '$gatewayBaseUrl/api/v1/agents/run';
  static String get gatewayAgentsExecutionsUrl => '$gatewayBaseUrl/api/v1/agents/executions';
  static String gatewayAgentDetailUrl(String type) => '$gatewayBaseUrl/api/v1/agents/$type';
  static String get agentsListUrl => '$webApiBaseUrl/api/agents/catalog';
  static String get directAgentsListUrl => '$aiServiceBaseUrl/api/v1/agents/list';
  static String get agentsRunUrl => '$webApiBaseUrl/api/agents/run';
  static String get agentsExecutionsUrl => '$webApiBaseUrl/api/agents/executions';
  static String agentDetailUrl(String type) => '$webApiBaseUrl/api/agents/registry/$type';
  static String get webAgentsUrl => '$webApiBaseUrl/api/agents';
  static String get orchestrationPlanUrl => '$webApiBaseUrl/api/orchestration/plan';
  static String get orchestrationExecuteUrl => '$webApiBaseUrl/api/orchestration/execute';
  static String get orchestrationReportUrl => '$webApiBaseUrl/api/orchestration/report';
  static String get orchestrationExecutionsUrl => '$webApiBaseUrl/api/orchestration/executions';
  static String orchestrationExecutionDetailUrl(String id) =>
      '$webApiBaseUrl/api/orchestration/executions/$id';
  static String orchestrationExecutionCancelUrl(String id) =>
      '$webApiBaseUrl/api/orchestration/executions/$id/cancel';
  static String orchestrationExecutionRetryUrl(String id) =>
      '$webApiBaseUrl/api/orchestration/executions/$id/retry';
  static String get gatewayOrchestrationExecutionsUrl => '$gatewayBaseUrl/api/v1/orchestration/executions';
  static String gatewayOrchestrationExecutionDetailUrl(String id) =>
      '$gatewayBaseUrl/api/v1/orchestration/executions/$id';
  static String gatewayOrchestrationExecutionCancelUrl(String id) =>
      '$gatewayBaseUrl/api/v1/orchestration/executions/$id/cancel';
  static String gatewayOrchestrationExecutionRetryUrl(String id) =>
      '$gatewayBaseUrl/api/v1/orchestration/executions/$id/retry';
  static String get workflowsUrl => '$webApiBaseUrl/api/workflows';
  static String workflowDetailUrl(String id) => '$webApiBaseUrl/api/workflows/$id';
  static String get workflowValidateUrl => '$webApiBaseUrl/api/workflows/validate';
  static String workflowExecuteUrl(String id) => '$webApiBaseUrl/api/workflows/$id/execute';
  static String workflowVersionsUrl(String id) => '$webApiBaseUrl/api/workflows/$id/versions';
  static String workflowVersionRestoreUrl(String id, int version) =>
      '$webApiBaseUrl/api/workflows/$id/versions/$version/restore';
  static String get workflowExecutionsUrl => '$webApiBaseUrl/api/workflows/executions';
  static String workflowExecutionDetailUrl(String execId) =>
      '$webApiBaseUrl/api/workflows/executions/$execId';
  static String workflowExecutionCancelUrl(String execId) =>
      '$webApiBaseUrl/api/workflows/executions/$execId/cancel';
  static String workflowExecutionRetryUrl(String execId) =>
      '$webApiBaseUrl/api/workflows/executions/$execId/retry';
  static String workflowExecutionApproveUrl(String execId) =>
      '$webApiBaseUrl/api/workflows/executions/$execId/approve';
  static String get workflowSchedulesUrl => '$webApiBaseUrl/api/workflows/schedules';
  static String workflowScheduleDetailUrl(String id) => '$webApiBaseUrl/api/workflows/schedules/$id';
  static String get workflowSchedulesRunDueUrl => '$webApiBaseUrl/api/workflows/schedules/run-due';
  static String get workflowAnalyticsUrl => '$webApiBaseUrl/api/workflows/analytics';
  static String get chatUrl => '$webApiBaseUrl/api/chat';
  static String get chatAttachmentsUrl => '$webApiBaseUrl/api/chat/attachments';
  static String get conversationsUrl => '$webApiBaseUrl/api/conversations';
  static String conversationDetailUrl(String id) => '$webApiBaseUrl/api/conversations/$id';
  static String conversationExportUrl(String id, {String format = 'md'}) =>
      '$webApiBaseUrl/api/conversations/$id/export?format=$format';
  static String messageFeedbackUrl(String conversationId, String messageId) =>
      '$webApiBaseUrl/api/conversations/$conversationId/messages/$messageId/feedback';
  static String get storageFilesUrl => '$webApiBaseUrl/api/storage/files';
  static String get storageUploadUrl => '$webApiBaseUrl/api/storage/upload';
  static String get memoryUrl => '$webApiBaseUrl/api/memory';
  static String get memorySearchUrl => '$webApiBaseUrl/api/memory/search';
  static String get memoryPolicyUrl => '$webApiBaseUrl/api/memory/policy';
  static String get projectsUrl => '$webApiBaseUrl/api/projects';
  static String projectDetailUrl(String id) => '$webApiBaseUrl/api/projects/$id';
  static String get projectsTasksUrl => '$webApiBaseUrl/api/projects/tasks';
  static String projectTasksUrl(String id) => '$webApiBaseUrl/api/projects/$id/tasks';
  static String projectTaskDetailUrl(String id, String taskId) =>
      '$webApiBaseUrl/api/projects/$id/tasks/$taskId';
  static String projectMembersUrl(String id) => '$webApiBaseUrl/api/projects/$id/members';
  static String projectLinkUrl(String id) => '$webApiBaseUrl/api/projects/$id/link';
  static String projectActivityUrl(String id) => '$webApiBaseUrl/api/projects/$id/activity';
  static String get reportsUrl => '$webApiBaseUrl/api/reports';
  static String reportDetailUrl(String id) => '$webApiBaseUrl/api/reports/$id';
  static String reportVersionRestoreUrl(String id, int version) =>
      '$webApiBaseUrl/api/reports/$id/versions/$version/restore';
  static String reportShareUrl(String id) => '$webApiBaseUrl/api/reports/$id/share';
  static String reportExportUrl(String id, {String format = 'pdf'}) =>
      '$webApiBaseUrl/api/reports/$id/export?format=$format';
  static String sharedReportUrl(String token) => '$webApiBaseUrl/api/reports/shared/$token';
  static String get kgStatsUrl => '$webApiBaseUrl/api/knowledge-graph/stats';
  static String get kgEntitiesUrl => '$webApiBaseUrl/api/knowledge-graph/entities';
  static String kgEntityNeighborsUrl(String id, {int depth = 1}) =>
      '$webApiBaseUrl/api/knowledge-graph/entities/$id/neighbors?depth=$depth';
  static String get kgRelationshipsUrl => '$webApiBaseUrl/api/knowledge-graph/relationships';
  static String get searchUrl => '$webApiBaseUrl/api/search';
  static String get researchUrl => '$webApiBaseUrl/api/research';
  static String get searchHistoryUrl => '$webApiBaseUrl/api/search/history';
  static String get searchSavedUrl => '$webApiBaseUrl/api/search/saved';
  static String get nexusAgentStreamUrl => '$webApiBaseUrl/api/nexus-agent';
  static String get feedbackUrl => '$webApiBaseUrl/api/nexus-agent/feedback';
  static String get exportTrainingDataUrl => '$webApiBaseUrl/api/nexus-agent/export-training-data';
  static String get agentTestUrl => '$webApiBaseUrl/api/nexus-agent/test';
  static String get ollamaChatUrl => '$ollamaBaseUrl/api/chat';
  static String get n8nWorkflowsUrl => '$webApiBaseUrl/api/workflows/n8n';
  static String get backendOrchestrationUrl => '$webApiBaseUrl/api/orchestration/execute';
  static String get knowledgeUrl => '$webApiBaseUrl/api/knowledge';
  static String knowledgeDetailUrl(String id) => '$webApiBaseUrl/api/knowledge/$id';
  static String knowledgeRetryUrl(String id) => '$webApiBaseUrl/api/knowledge/$id/retry';
  static String get knowledgeSearchUrl => '$webApiBaseUrl/api/knowledge/search';
  static String get knowledgeQaUrl => '$webApiBaseUrl/api/knowledge/qa';
  static String get knowledgeJobsUrl => '$webApiBaseUrl/api/knowledge/jobs';
  static String get profileUrl => '$webApiBaseUrl/api/profile';
  static String get userSettingsUrl => '$webApiBaseUrl/api/settings/user';
  static String get organizationSettingsUrl => '$webApiBaseUrl/api/settings/organization';
  static String get notificationsUrl => '$webApiBaseUrl/api/notifications';
  static String get notificationsPreferencesUrl => '$webApiBaseUrl/api/notifications/preferences';
  static String get notificationsPushTokenUrl => '$webApiBaseUrl/api/notifications/push-token';
  static String get notificationsStreamUrl => '$webApiBaseUrl/api/notifications/stream';
  static String dashboardStatsUrl({String range = '30d'}) =>
      '$webApiBaseUrl/api/dashboard/stats?range=$range';
  static String analyticsUrl({String range = '30d'}) =>
      '$webApiBaseUrl/api/analytics?range=$range';
  static String aiUsageUrl({String range = '30d'}) =>
      '$webApiBaseUrl/api/ai/usage?range=$range';
  static String adminSummaryUrl({String range = '30d'}) =>
      '$webApiBaseUrl/api/admin/summary?range=$range';
  static String adminUsersUrl({String search = '', String role = 'ALL'}) =>
      '$webApiBaseUrl/api/admin/users?search=${Uri.encodeQueryComponent(search)}&role=${Uri.encodeQueryComponent(role)}';
  static String get adminRolesUrl => '$webApiBaseUrl/api/admin/roles';
  static String get adminOrganizationsUrl => '$webApiBaseUrl/api/admin/organizations';
  static String get adminBillingUrl => '$webApiBaseUrl/api/admin/billing';
  static String get adminModelsUrl => '$webApiBaseUrl/api/admin/models';
  static String get adminPromptsUrl => '$webApiBaseUrl/api/admin/prompts';
  static String adminWorkflowsUrl({String status = 'ALL'}) =>
      '$webApiBaseUrl/api/admin/workflows?status=${Uri.encodeQueryComponent(status)}';
  static String adminLogsUrl({String search = '', String event = ''}) =>
      '$webApiBaseUrl/api/admin/logs?search=${Uri.encodeQueryComponent(search)}&event=${Uri.encodeQueryComponent(event)}';
  static String get adminSecurityUrl => '$webApiBaseUrl/api/admin/security';
  static String get adminFeaturesUrl => '$webApiBaseUrl/api/admin/features';
  static String get adminSettingsUrl => '$webApiBaseUrl/api/admin/settings';
  static String get adminSystemUrl => '$webApiBaseUrl/api/admin/system';

  /// Probe connectivity against Web API Gateway, FastAPI Gateway, and Core Backend.
  static Future<Map<String, dynamic>> testConnection([String? candidateHost]) async {
    final rawInput = candidateHost?.trim() ?? '';
    final targets = rawInput.isNotEmpty
        ? [rawInput]
        : ArraySet([
            if (_devBaseUrl.isNotEmpty && _environment == NexusEnvironment.development) _devBaseUrl,
            _activeHost,
            defaultEmulatorIp,
            defaultLocalhost,
          ]);

    final stopwatch = Stopwatch()..start();

    for (final entry in targets) {
      final isExplicitUrl = entry.startsWith('http://') ||
          entry.startsWith('https://') ||
          RegExp(r'^[^/:]+:\d+$').hasMatch(entry);
      final webBase = isExplicitUrl
          ? _normalizeBaseUrl(entry)
          : (isDomainHost(entry) ? 'https://$entry' : 'http://$entry:3000');

      for (final path in ['/api/health?probe=live', '/api/health']) {
        try {
          final res = await http
              .get(Uri.parse('$webBase$path'))
              .timeout(const Duration(milliseconds: 3500));
          if (res.statusCode == 200 || res.statusCode == 503) {
            stopwatch.stop();
            await setHost(entry);
            return {
              'success': res.statusCode == 200,
              'type': 'web_bff',
              'host': _activeHost,
              'baseUrl': webBase,
              'environment': _environment.name,
              'latencyMs': stopwatch.elapsedMilliseconds,
              'message': res.statusCode == 200
                  ? 'Connected to NEXUS Web BFF ($webBase)'
                  : 'NEXUS Web reachable at $webBase (some dependencies degraded)',
            };
          }
        } catch (_) {}
      }

      if (!isExplicitUrl) {
        final host = _cleanHost(entry);
        final gwBase = isDomainHost(host) ? 'https://$host' : 'http://$host:8080';
        try {
          final res = await http
              .get(Uri.parse('$gwBase/health?probe=live'))
              .timeout(const Duration(milliseconds: 2500));
          if (res.statusCode == 200) {
            stopwatch.stop();
            if (host != _activeHost) {
              await setHost(host);
            }
            return {
              'success': true,
              'type': 'api_gateway',
              'host': host,
              'environment': _environment.name,
              'latencyMs': stopwatch.elapsedMilliseconds,
              'message': 'Connected to NEXUS API Gateway ($gwBase)',
            };
          }
        } catch (_) {}

        if (!isDomainHost(host)) {
          try {
            final res = await http
                .get(Uri.parse('http://$host:8000/v1/health'))
                .timeout(const Duration(milliseconds: 2000));
            if (res.statusCode == 200) {
              stopwatch.stop();
              if (host != _activeHost) {
                await setHost(host);
              }
              return {
                'success': true,
                'type': 'core_api',
                'host': host,
                'environment': _environment.name,
                'latencyMs': stopwatch.elapsedMilliseconds,
                'message': 'Connected to FastAPI Core API ($host:8000)',
              };
            }
          } catch (_) {}
        }
      }
    }

    stopwatch.stop();
    final testedUrl = rawInput.isNotEmpty
        ? (rawInput.startsWith('http://') || rawInput.startsWith('https://')
            ? rawInput
            : _normalizeBaseUrl(rawInput))
        : webApiBaseUrl;
    return {
      'success': false,
      'environment': _environment.name,
      'latencyMs': stopwatch.elapsedMilliseconds,
      'message':
          'Cannot reach $testedUrl (${_environment.name}). On a real phone, use your PC Wi-Fi IP (allow port 3000 in firewall) or USB adb reverse with "localhost".',
    };
  }

  static List<String> ArraySet(List<String> list) {
    final seen = <String>{};
    return list.where((item) => seen.add(item)).toList();
  }
}
