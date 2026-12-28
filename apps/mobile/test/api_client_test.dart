import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:nexus_mobile/config/api_config.dart';
import 'package:nexus_mobile/config/environment.dart';
import 'package:nexus_mobile/services/api_service.dart';
import 'package:nexus_mobile/services/auth_service.dart';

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

  test('ApiConfig preserves LAN IP, custom ports, and HTTPS tunnels in development mode', () async {
    SharedPreferences.setMockInitialValues({});
    await ApiConfig.setEnvironment(NexusEnvironment.development);

    await ApiConfig.setHost('192.168.1.42');
    expect(ApiConfig.currentHost, '192.168.1.42');
    expect(ApiConfig.webApiBaseUrl, 'http://192.168.1.42:3000');

    await ApiConfig.setHost('http://192.168.1.42:3001');
    expect(ApiConfig.webApiBaseUrl, 'http://192.168.1.42:3001');

    await ApiConfig.setHost('https://nexus-tunnel.trycloudflare.com');
    expect(ApiConfig.webApiBaseUrl, 'https://nexus-tunnel.trycloudflare.com');

    await ApiConfig.setHost('localhost');
    expect(ApiConfig.webApiBaseUrl, 'http://localhost:3000');
  });

  test('AuthService handles register and non-JSON error responses safely', () async {
    SharedPreferences.setMockInitialValues({});
    await ApiConfig.setEnvironment(NexusEnvironment.development, customBaseUrl: '192.168.1.42');

    final mockClient = MockClient((req) async {
      if (req.url.path == '/api/auth/register') {
        return http.Response(
          jsonEncode({
            'success': true,
            'token': 'jwt_test_123',
            'refreshToken': 'rt_test_123',
            'user': {
              'id': 'u_1',
              'name': 'Mobile Tester',
              'email': 'mobile@nexus.local',
              'role': 'ADMIN',
              'orgName': 'Mobile Org',
            },
          }),
          201,
        );
      }
      return http.Response('<html>502 Bad Gateway</html>', 502);
    });

    final auth = AuthService(client: mockClient);
    final ok = await auth.signUp(
      name: 'Mobile Tester',
      email: 'mobile@nexus.local',
      password: 'Password123',
    );
    expect(ok.success, isTrue);
    expect(ok.user?.email, 'mobile@nexus.local');

    final badGw = await auth.signIn('mobile@nexus.local', 'Password123');
    expect(badGw.success, isFalse);
    expect(badGw.message, contains('HTTP 502'));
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
