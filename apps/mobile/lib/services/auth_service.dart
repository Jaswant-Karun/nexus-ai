import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import 'biometric_service.dart';
import 'secure_storage_service.dart';

class UserProfile {
  final String id;
  final String name;
  final String email;
  final String role;
  final String orgName;
  final String? emailVerifiedAt;
  final bool twoFactorEnabled;

  const UserProfile({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    required this.orgName,
    this.emailVerifiedAt,
    this.twoFactorEnabled = false,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: (json['id'] ?? json['sub'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: (json['role'] ?? 'MEMBER').toString(),
      orgName: (json['orgName'] ?? 'NEXUS Organization').toString(),
      emailVerifiedAt: json['emailVerifiedAt']?.toString(),
      twoFactorEnabled: json['twoFactorEnabled'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'email': email,
        'role': role,
        'orgName': orgName,
        'emailVerifiedAt': emailVerifiedAt,
        'twoFactorEnabled': twoFactorEnabled,
      };
}

class AuthResult {
  final bool success;
  final String message;
  final bool requires2fa;
  final String? challengeToken;
  final UserProfile? user;

  const AuthResult({
    required this.success,
    required this.message,
    this.requires2fa = false,
    this.challengeToken,
    this.user,
  });
}

class AuthService {
  AuthService._();
  static final AuthService instance = AuthService._();

  static const String _keyAccessToken = 'access_token';
  static const String _keyRefreshToken = 'refresh_token';
  static const String _keyUserProfile = 'user_profile';

  final SecureStorageService _storage = SecureStorageService.instance;

  String? _accessToken;
  String? _refreshToken;
  UserProfile? _currentUser;

  bool get isAuthenticated => _accessToken != null && _currentUser != null;
  String? get token => _accessToken;
  String? get refreshToken => _refreshToken;
  UserProfile? get currentUser => _currentUser;

  Future<void> _persistSession({
    required String accessToken,
    String? refreshToken,
    UserProfile? user,
  }) async {
    _accessToken = accessToken;
    if (refreshToken != null && refreshToken.isNotEmpty) {
      _refreshToken = refreshToken;
      await _storage.write(_keyRefreshToken, refreshToken);
    }
    await _storage.write(_keyAccessToken, accessToken);
    if (user != null) {
      _currentUser = user;
      await _storage.write(_keyUserProfile, jsonEncode(user.toJson()));
      await BiometricService.saveLastUser(user.email);
    }
  }

  Future<void> _clearLocalSession() async {
    _accessToken = null;
    _refreshToken = null;
    _currentUser = null;
    await _storage.delete(_keyAccessToken);
    await _storage.delete(_keyRefreshToken);
    await _storage.delete(_keyUserProfile);
  }

  /// Restore persisted session on app launch, validating or rotating via refresh token.
  Future<bool> restoreSession() async {
    try {
      await ApiConfig.init();
      _accessToken = await _storage.read(_keyAccessToken);
      _refreshToken = await _storage.read(_keyRefreshToken);
      final rawProfile = await _storage.read(_keyUserProfile);
      if (rawProfile != null && rawProfile.isNotEmpty) {
        _currentUser = UserProfile.fromJson(jsonDecode(rawProfile) as Map<String, dynamic>);
      }

      if (_accessToken == null && _refreshToken == null) {
        return false;
      }

      if (_accessToken != null) {
        final meRes = await http
            .get(
              Uri.parse(ApiConfig.meUrl),
              headers: {'Authorization': 'Bearer $_accessToken'},
            )
            .timeout(const Duration(seconds: 6));

        if (meRes.statusCode == 200) {
          final data = jsonDecode(meRes.body) as Map<String, dynamic>;
          if (data['authenticated'] == true && data['user'] != null) {
            _currentUser = UserProfile.fromJson(data['user'] as Map<String, dynamic>);
            await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
            return true;
          }
        }
      }

      if (_refreshToken != null) {
        return await refreshSession();
      }
    } catch (_) {
      // Offline / unreachable: keep stored tokens if we have both accessToken & profile,
      // but never fabricate admin privileges when empty.
      if (_accessToken != null && _currentUser != null) {
        return true;
      }
    }

    await _clearLocalSession();
    return false;
  }

  /// Exchange refresh token for rotated access + refresh credentials.
  Future<bool> refreshSession() async {
    final rt = _refreshToken ?? await _storage.read(_keyRefreshToken);
    if (rt == null || rt.isEmpty) return false;

    try {
      await ApiConfig.init();
      final res = await http
          .post(
            Uri.parse(ApiConfig.refreshUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'refreshToken': rt}),
          )
          .timeout(const Duration(seconds: 6));

      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final newAccess = data['token']?.toString() ?? '';
        final newRefresh = data['refreshToken']?.toString();
        final userMap = data['user'] as Map<String, dynamic>?;
        if (data['success'] == true && newAccess.isNotEmpty) {
          await _persistSession(
            accessToken: newAccess,
            refreshToken: newRefresh,
            user: userMap != null ? UserProfile.fromJson(userMap) : _currentUser,
          );
          return true;
        }
      }
    } catch (_) {
      return false;
    }

    await _clearLocalSession();
    return false;
  }

  Future<AuthResult> signIn(String email, String password) async {
    try {
      await ApiConfig.init();
      final response = await http
          .post(
            Uri.parse(ApiConfig.loginUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'email': email.trim(), 'password': password}),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(response.body) as Map<String, dynamic>;

      if (data['requires2fa'] == true && data['challengeToken'] != null) {
        return AuthResult(
          success: false,
          requires2fa: true,
          challengeToken: data['challengeToken'].toString(),
          message: (data['message'] ?? 'Verification code sent to your email.').toString(),
        );
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && data['success'] == true) {
        final token = data['token']?.toString() ?? '';
        final refresh = data['refreshToken']?.toString();
        final user = data['user'] != null
            ? UserProfile.fromJson(data['user'] as Map<String, dynamic>)
            : null;
        if (token.isNotEmpty && user != null) {
          await _persistSession(accessToken: token, refreshToken: refresh, user: user);
          return AuthResult(success: true, message: 'Signed in', user: user);
        }
      }

      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Invalid email or password.').toString(),
      );
    } catch (_) {
      return const AuthResult(
        success: false,
        message: 'Unable to reach NEXUS AI authentication server. Check your server host in Settings.',
      );
    }
  }

  Future<AuthResult> signUp({
    required String name,
    required String email,
    required String password,
    String orgName = '',
  }) async {
    try {
      await ApiConfig.init();
      final response = await http
          .post(
            Uri.parse(ApiConfig.registerUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'name': name.trim(),
              'email': email.trim(),
              'password': password,
              if (orgName.trim().isNotEmpty) 'orgName': orgName.trim(),
            }),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(response.body) as Map<String, dynamic>;
      if (response.statusCode >= 200 && response.statusCode < 300 && data['success'] == true) {
        final token = data['token']?.toString() ?? '';
        final refresh = data['refreshToken']?.toString();
        final user = data['user'] != null
            ? UserProfile.fromJson(data['user'] as Map<String, dynamic>)
            : null;
        if (token.isNotEmpty && user != null) {
          await _persistSession(accessToken: token, refreshToken: refresh, user: user);
          return AuthResult(success: true, message: 'Account created', user: user);
        }
      }

      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Registration failed.').toString(),
      );
    } catch (_) {
      return const AuthResult(
        success: false,
        message: 'Network error while creating account.',
      );
    }
  }

  Future<AuthResult> requestOtp({String? challengeToken}) async {
    try {
      await ApiConfig.init();
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (challengeToken == null && _accessToken != null) {
        headers['Authorization'] = 'Bearer $_accessToken';
      }
      final res = await http
          .post(
            Uri.parse(ApiConfig.otpRequestUrl),
            headers: headers,
            body: jsonEncode(
              challengeToken != null ? {'challengeToken': challengeToken} : <String, dynamic>{},
            ),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'OTP sent to your email.').toString(),
        );
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Failed to request OTP code.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error while requesting OTP code.');
    }
  }

  Future<AuthResult> verifyOtp({
    required String code,
    String? challengeToken,
    bool enableTwoFactor = false,
  }) async {
    try {
      await ApiConfig.init();
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (challengeToken == null && _accessToken != null) {
        headers['Authorization'] = 'Bearer $_accessToken';
      }
      final res = await http
          .post(
            Uri.parse(ApiConfig.otpVerifyUrl),
            headers: headers,
            body: jsonEncode({
              'code': code.trim(),
              if (challengeToken != null) 'challengeToken': challengeToken,
              if (enableTwoFactor) 'enableTwoFactor': true,
            }),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        final token = data['token']?.toString();
        final refresh = data['refreshToken']?.toString();
        final userMap = data['user'] as Map<String, dynamic>?;
        if (token != null && token.isNotEmpty) {
          await _persistSession(
            accessToken: token,
            refreshToken: refresh,
            user: userMap != null ? UserProfile.fromJson(userMap) : _currentUser,
          );
        }
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'Verification succeeded.').toString(),
          user: _currentUser,
        );
      }

      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Invalid or expired OTP code.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error while verifying OTP code.');
    }
  }

  Future<AuthResult> forgotPassword(String email) async {
    try {
      await ApiConfig.init();
      final res = await http
          .post(
            Uri.parse(ApiConfig.forgotPasswordUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'email': email.trim()}),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'Reset instructions sent if account exists.').toString(),
        );
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Unable to send reset email.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error while requesting reset link.');
    }
  }

  Future<AuthResult> resetPassword({
    required String token,
    required String password,
  }) async {
    try {
      await ApiConfig.init();
      final res = await http
          .post(
            Uri.parse(ApiConfig.resetPasswordUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'token': token.trim(), 'password': password}),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'Password updated.').toString(),
        );
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Invalid or expired reset token.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error while resetting password.');
    }
  }

  /// Restore authenticated session using securely stored refresh token after biometric unlock.
  Future<AuthResult> signInBiometric() async {
    final storedRefresh = await _storage.read(_keyRefreshToken);
    if (storedRefresh == null || storedRefresh.isEmpty) {
      return const AuthResult(
        success: false,
        message: 'Sign in with your email and password once to bind your biometric session.',
      );
    }
    _refreshToken = storedRefresh;
    final refreshed = await refreshSession();
    if (refreshed) {
      return AuthResult(success: true, message: 'Biometric session unlocked', user: _currentUser);
    }
    return const AuthResult(
      success: false,
      message: 'Stored session expired or revoked. Please sign in with your password.',
    );
  }

  Future<void> signOut({bool allSessions = false}) async {
    try {
      await ApiConfig.init();
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (_accessToken != null) {
        headers['Authorization'] = 'Bearer $_accessToken';
      }
      await http
          .post(
            Uri.parse(ApiConfig.logoutUrl),
            headers: headers,
            body: jsonEncode({
              if (_refreshToken != null) 'refreshToken': _refreshToken,
              if (allSessions) 'allSessions': true,
            }),
          )
          .timeout(const Duration(seconds: 5));
    } catch (_) {
      // Best-effort server revocation
    } finally {
      await _clearLocalSession();
    }
  }
}
