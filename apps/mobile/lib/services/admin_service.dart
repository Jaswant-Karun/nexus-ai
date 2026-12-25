import '../config/api_config.dart';
import 'api_service.dart';

class AdminService {
  AdminService._();
  static final AdminService instance = AdminService._();

  Future<Map<String, dynamic>> getSummary({String range = '30d'}) async {
    final res = await ApiService.instance.get(ApiConfig.adminSummaryUrl(range: range));
    return _extractMap(res);
  }

  Future<Map<String, dynamic>> getSystemHealth() async {
    final res = await ApiService.instance.get(ApiConfig.adminSystemUrl);
    return _extractMap(res);
  }

  Future<List<Map<String, dynamic>>> getUsers({String search = '', String role = 'ALL'}) async {
    final res = await ApiService.instance.get(ApiConfig.adminUsersUrl(search: search, role: role));
    return _extractList(res);
  }

  Future<void> updateUser({
    required String userId,
    String? role,
    bool? locked,
    bool? revokeSessions,
  }) async {
    await ApiService.instance.patch(
      ApiConfig.adminUsersUrl(),
      body: {
        'userId': userId,
        if (role != null) 'role': role,
        if (locked != null) 'locked': locked,
        if (revokeSessions != null) 'revokeSessions': revokeSessions,
      },
    );
  }

  Future<Map<String, dynamic>> getRoles() async {
    final res = await ApiService.instance.get(ApiConfig.adminRolesUrl);
    return _extractMap(res);
  }

  Future<List<Map<String, dynamic>>> getOrganizations() async {
    final res = await ApiService.instance.get(ApiConfig.adminOrganizationsUrl);
    return _extractList(res);
  }

  Future<Map<String, dynamic>> getBilling() async {
    final res = await ApiService.instance.get(ApiConfig.adminBillingUrl);
    return _extractMap(res);
  }

  Future<void> updateBillingPlan({required String organizationId, required String plan}) async {
    await ApiService.instance.patch(
      ApiConfig.adminBillingUrl,
      body: {'organizationId': organizationId, 'plan': plan},
    );
  }

  Future<Map<String, dynamic>> getModels() async {
    final res = await ApiService.instance.get(ApiConfig.adminModelsUrl);
    return _extractMap(res);
  }

  Future<List<Map<String, dynamic>>> getPrompts() async {
    final res = await ApiService.instance.get(ApiConfig.adminPromptsUrl);
    return _extractList(res);
  }

  Future<void> togglePrompt({required String id, required bool enabled}) async {
    await ApiService.instance.patch(
      ApiConfig.adminPromptsUrl,
      body: {'id': id, 'enabled': enabled},
    );
  }

  Future<Map<String, dynamic>> getWorkflows({String status = 'ALL'}) async {
    final res = await ApiService.instance.get(ApiConfig.adminWorkflowsUrl(status: status));
    return _extractMap(res);
  }

  Future<void> workflowAction({required String action, required String executionId}) async {
    await ApiService.instance.post(
      ApiConfig.adminWorkflowsUrl(),
      body: {'action': action, 'executionId': executionId},
    );
  }

  Future<List<Map<String, dynamic>>> getAuditLogs({String search = '', String event = ''}) async {
    final res = await ApiService.instance.get(ApiConfig.adminLogsUrl(search: search, event: event));
    return _extractList(res);
  }

  Future<Map<String, dynamic>> getSecurity() async {
    final res = await ApiService.instance.get(ApiConfig.adminSecurityUrl);
    return _extractMap(res);
  }

  Future<void> securityAction({required String action, required String id}) async {
    await ApiService.instance.post(
      ApiConfig.adminSecurityUrl,
      body: {'action': action, 'id': id},
    );
  }

  Future<List<Map<String, dynamic>>> getFeatures() async {
    final res = await ApiService.instance.get(ApiConfig.adminFeaturesUrl);
    return _extractList(res);
  }

  Future<void> toggleFeature({required String id, required bool enabled}) async {
    await ApiService.instance.patch(
      ApiConfig.adminFeaturesUrl,
      body: {'id': id, 'enabled': enabled},
    );
  }

  Future<Map<String, dynamic>> getSettings() async {
    final res = await ApiService.instance.get(ApiConfig.adminSettingsUrl);
    return _extractMap(res);
  }

  Future<void> saveSettings(Map<String, dynamic> settings) async {
    await ApiService.instance.patch(ApiConfig.adminSettingsUrl, body: settings);
  }

  Map<String, dynamic> _extractMap(dynamic res) {
    if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
      return res['data'] as Map<String, dynamic>;
    }
    if (res is Map<String, dynamic>) return res;
    return {};
  }

  List<Map<String, dynamic>> _extractList(dynamic res) {
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List).whereType<Map<String, dynamic>>().toList();
    }
    return [];
  }
}
