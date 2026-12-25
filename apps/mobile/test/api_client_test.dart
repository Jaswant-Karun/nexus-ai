import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:nexus_mobile/config/api_config.dart';
import 'package:nexus_mobile/config/environment.dart';
import 'package:nexus_mobile/services/api_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('EnvironmentConfig resolves development, staging, and production cleanly', () async {
    SharedPreferences.setMockInitialValues({});
    await ApiConfig.setEnvironment(
      NexusEnvironment.staging,
      customBaseUrl: 'https://staging.nexus-ai.example.com',
    );
    expect(ApiConfig.currentEnvironment, NexusEnvironment.staging);
    expect(ApiConfig.webApiBaseUrl, 'https://staging.nexus-ai.example.com');
    expect(ApiConfig.gatewayAgentsListUrl, 'https://staging.nexus-ai.example.com/api/v1/agents');

    await ApiConfig.setEnvironment(
      NexusEnvironment.production,
      customBaseUrl: 'https://api.nexus-ai.example.com',
    );
    expect(ApiConfig.currentEnvironment, NexusEnvironment.production);
    expect(ApiConfig.webApiBaseUrl, 'https://api.nexus-ai.example.com');
    expect(ApiConfig.loginUrl, 'https://api.nexus-ai.example.com/api/auth/login');
    expect(ApiConfig.storageUploadUrl, 'https://api.nexus-ai.example.com/api/storage/upload');
    expect(ApiConfig.chatUrl, 'https://api.nexus-ai.example.com/api/chat');
    expect(ApiConfig.workflowExecuteUrl('wf_1'), 'https://api.nexus-ai.example.com/api/workflows/wf_1/execute');
    expect(ApiConfig.reportExportUrl('rep_1'), 'https://api.nexus-ai.example.com/api/reports/rep_1/export?format=pdf');
  });

  test('ApiService generates X-Request-Id headers and avoids hardcoded credentials', () {
    final reqId = ApiService.instance.generateRequestId();
    expect(reqId.startsWith('nxm_'), isTrue);

    final headers = ApiService.instance.buildHeaders();
    expect(headers['Accept'], 'application/json');
    expect(headers['X-Request-Id'], isNotNull);
    expect(headers['Authorization'], isNull);
  });
}
