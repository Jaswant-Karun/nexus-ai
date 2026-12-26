import 'dart:convert';
import 'dart:typed_data';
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

  group('Flutter 20-Step User Journey & Failure Handling', () {
    test('executes register -> verify -> login -> project -> AWSE -> report PDF -> reopened chat', () async {
      SharedPreferences.setMockInitialValues({});
      await ApiConfig.setEnvironment(
        NexusEnvironment.development,
        customBaseUrl: 'http://localhost:3000',
      );

      final calls = <String>[];
      final client = MockClient((req) async {
        calls.add('${req.method} ${req.url.path}');
        if (req.url.path.endsWith('/api/auth/register')) {
          return http.Response(
            jsonEncode({
              'success': true,
              'token': 'jwt_reg_1',
              'refreshToken': 'rt_reg_1',
              'user': {
                'id': 'u_1',
                'name': 'Mobile E2E',
                'email': 'mobile@nexus.test',
                'role': 'ADMIN',
                'orgName': 'Mobile Org',
              },
            }),
            201,
          );
        }
        if (req.url.path.endsWith('/api/auth/verify-email')) {
          return http.Response(jsonEncode({'success': true, 'message': 'Verified'}), 200);
        }
        if (req.url.path.endsWith('/api/auth/login')) {
          return http.Response(
            jsonEncode({
              'success': true,
              'token': 'jwt_login_1',
              'refreshToken': 'rt_login_1',
              'user': {
                'id': 'u_1',
                'name': 'Mobile E2E',
                'email': 'mobile@nexus.test',
                'role': 'ADMIN',
                'orgName': 'Mobile Org',
              },
            }),
            200,
          );
        }
        if (req.url.path.endsWith('/api/projects') && req.method == 'POST') {
          return http.Response(jsonEncode({'success': true, 'data': {'id': 'proj_1'}}), 201);
        }
        if (req.url.path.endsWith('/api/orchestration/execute')) {
          return http.Response(
            jsonEncode({
              'execution_id': 'exec_1',
              'status': 'completed',
              'final_solution': 'ESP32 + LoRa + solar battery',
            }),
            200,
          );
        }
        if (req.url.path.endsWith('/api/reports') && req.method == 'POST') {
          return http.Response(jsonEncode({'success': true, 'data': {'id': 'rep_1'}}), 201);
        }
        if (req.url.path.endsWith('/api/reports/rep_1/export')) {
          return http.Response.bytes(Uint8List.fromList(utf8.encode('%PDF-1.4\nmock')), 200);
        }
        if (req.url.path.endsWith('/api/conversations') && req.method == 'POST') {
          return http.Response(jsonEncode({'success': true, 'data': {'id': 'conv_1'}}), 201);
        }
        return http.Response(jsonEncode({'success': false, 'error': 'Unexpected ${req.url.path}'}), 404);
      });

      final auth = AuthService(client: client);
      final reg = await auth.signUp(
        name: 'Mobile E2E',
        email: 'mobile@nexus.test',
        password: 'Password123!',
        orgName: 'Mobile Org',
      );
      expect(reg.success, isTrue);

      final api = ApiService(client: client);
      final verifyRes = await api.get('http://localhost:3000/api/auth/verify-email?token=tok1');
      expect((verifyRes as Map)['success'], isTrue);

      final login = await auth.signIn('mobile@nexus.test', 'Password123!');
      expect(login.success, isTrue);

      final projRes = await api.post(
        ApiConfig.projectsUrl,
        body: {'name': 'Smart Irrigation', 'description': 'Mobile E2E project'},
      );
      expect((projRes as Map)['data']['id'], 'proj_1');

      final awseRes = await api.post(
        ApiConfig.orchestrationExecuteUrl,
        body: {'problem': 'Design a low-cost smart irrigation system for small farmers.'},
      );
      expect((awseRes as Map)['status'], 'completed');

      final repRes = await api.post(
        ApiConfig.reportsUrl,
        body: {'title': 'Smart Irrigation Report', 'projectId': 'proj_1'},
      );
      final reportId = (repRes as Map)['data']['id'] as String;

      final pdfBytes = await api.getBytes('${ApiConfig.reportDetailUrl(reportId)}/export?format=pdf');
      expect(ascii.decode(pdfBytes.take(5).toList()), '%PDF-');

      final convRes = await api.post(
        ApiConfig.conversationsUrl,
        body: {'title': 'Follow-up', 'projectId': 'proj_1'},
      );
      expect((convRes as Map)['data']['id'], 'conv_1');
      expect(calls.length, greaterThanOrEqualTo(8));
    });

    test('propagates network interruption errors without fabricating success', () async {
      SharedPreferences.setMockInitialValues({});
      final client = MockClient((_) async => throw Exception('SocketException: Connection refused'));
      final api = ApiService(client: client);

      expect(
        () => api.post(
          'http://localhost:3000/api/orchestration/execute',
          body: {'problem': 'Test network interruption handling'},
        ),
        throwsException,
      );
    });
  });
}
