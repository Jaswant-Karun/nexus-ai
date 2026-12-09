import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:nexus_mobile/services/auth_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('AuthService starts unauthenticated with no hardcoded credentials', () {
    expect(AuthService.instance.isAuthenticated, isFalse);
    expect(AuthService.instance.currentUser, isNull);
    expect(AuthService.instance.token, isNull);
  });

  test('AuthService biometric sign in rejects when no refresh session is stored', () async {
    SharedPreferences.setMockInitialValues({});
    final result = await AuthService.instance.signInBiometric();
    expect(result.success, isFalse);
    expect(AuthService.instance.isAuthenticated, isFalse);
  });

  test('UserProfile parses authenticated API payload', () {
    final profile = UserProfile.fromJson({
      'id': 'usr_123',
      'name': 'Jane Doe',
      'email': 'jane@nexus.ai',
      'role': 'MEMBER',
      'orgName': 'Acme AI',
      'twoFactorEnabled': true,
    });
    expect(profile.id, equals('usr_123'));
    expect(profile.role, equals('MEMBER'));
    expect(profile.twoFactorEnabled, isTrue);
  });
}
