import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import 'biometric_service.dart';
import 'connectivity_service.dart';
import 'secure_storage_service.dart';

class UserProfile {
  final String id;
  final String name;
  final String email;
  final String role;
  final String orgName;
  final String? orgPlan;
  final String? avatarUrl;
  final String? emailVerifiedAt;
  final bool twoFactorEnabled;
  final int conversationsCount;
  final int agentsCount;
  final int workflowsCount;
  final int filesCount;

  const UserProfile({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    required this.orgName,
    this.orgPlan,
    this.avatarUrl,
    this.emailVerifiedAt,
    this.twoFactorEnabled = false,
    this.conversationsCount = 0,
    this.agentsCount = 0,
    this.workflowsCount = 0,
    this.filesCount = 0,
  });

  bool get isEmailVerified => emailVerifiedAt != null && emailVerifiedAt!.isNotEmpty;

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    final org = json['organization'] as Map<String, dynamic>?;
    final counts = json['_count'] as Map<String, dynamic>?;
    return UserProfile(
      id: (json['id'] ?? json['sub'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: (json['role'] ?? 'MEMBER').toString(),
      orgName: (org?['name'] ?? json['orgName'] ?? 'NEXUS Organization').toString(),
      orgPlan: (org?['plan'] ?? json['orgPlan'])?.toString(),
      avatarUrl: json['avatarUrl']?.toString(),
      emailVerifiedAt: json['emailVerifiedAt']?.toString(),
      twoFactorEnabled: json['twoFactorEnabled'] == true,
      conversationsCount: (counts?['conversations'] as num?)?.toInt() ?? 0,
      agentsCount: (counts?['agents'] as num?)?.toInt() ?? 0,
      workflowsCount: (counts?['workflows'] as num?)?.toInt() ?? 0,
      filesCount: (counts?['uploadedFiles'] as num?)?.toInt() ?? 0,
    );
  }

  UserProfile copyWith({
    String? name,
    String? email,
    String? orgName,
    String? orgPlan,
    String? avatarUrl,
    String? emailVerifiedAt,
    bool? twoFactorEnabled,
    int? conversationsCount,
    int? agentsCount,
    int? workflowsCount,
    int? filesCount,
  }) {
    return UserProfile(
      id: id,
      name: name ?? this.name,
      email: email ?? this.email,
      role: role,
      orgName: orgName ?? this.orgName,
      orgPlan: orgPlan ?? this.orgPlan,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      emailVerifiedAt: emailVerifiedAt ?? this.emailVerifiedAt,
      twoFactorEnabled: twoFactorEnabled ?? this.twoFactorEnabled,
      conversationsCount: conversationsCount ?? this.conversationsCount,
      agentsCount: agentsCount ?? this.agentsCount,
      workflowsCount: workflowsCount ?? this.workflowsCount,
      filesCount: filesCount ?? this.filesCount,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'email': email,
        'role': role,
        'orgName': orgName,
        if (orgPlan != null) 'orgPlan': orgPlan,
        if (avatarUrl != null) 'avatarUrl': avatarUrl,
        'emailVerifiedAt': emailVerifiedAt,
        'twoFactorEnabled': twoFactorEnabled,
        '_count': {
          'conversations': conversationsCount,
          'agents': agentsCount,
          'workflows': workflowsCount,
          'uploadedFiles': filesCount,
        },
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

class AuthService extends ChangeNotifier {
  AuthService({http.Client? client}) : _client = client ?? http.Client();
  static final AuthService instance = AuthService();

  static const String _keyAccessToken = 'access_token';
  static const String _keyRefreshToken = 'refresh_token';
  static const String _keyUserProfile = 'user_profile';
  static const String _keyOfflineMode = 'offline_mode';

  final http.Client _client;
  final SecureStorageService _storage = SecureStorageService.instance;

  String? _accessToken;
  String? _refreshToken;
  UserProfile? _currentUser;
  bool _isOfflineMode = false;
  Completer<bool>? _refreshCompleter;
  int _refreshCallsCount = 0;

  bool get isAuthenticated => _accessToken != null && _currentUser != null;
  bool get isOfflineMode => _isOfflineMode && _accessToken == null;
  bool get hasWorkspaceAccess => isAuthenticated || isOfflineMode;
  String? get token => _accessToken;
  String? get refreshToken => _refreshToken;
  UserProfile? get currentUser => _currentUser;

  @visibleForTesting
  int get debugRefreshCallsCount => _refreshCallsCount;

  Future<void> _persistSession({
    required String accessToken,
    String? refreshToken,
    UserProfile? user,
  }) async {
    _isOfflineMode = false;
    await _storage.delete(_keyOfflineMode);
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
    notifyListeners();
  }

  /// Enter standalone on-device workspace when no laptop/cloud backend is running.
  Future<void> enterOfflineMode({String name = 'On-Device User'}) async {
    _accessToken = null;
    _refreshToken = null;
    _isOfflineMode = true;
    _currentUser = UserProfile(
      id: 'local_device',
      name: name.trim().isEmpty ? 'On-Device User' : name.trim(),
      email: 'offline@device.local',
      role: 'OFFLINE',
      orgName: 'Standalone On-Device Mode',
      orgPlan: 'ON-DEVICE',
    );
    await _storage.delete(_keyAccessToken);
    await _storage.delete(_keyRefreshToken);
    await _storage.write(_keyOfflineMode, 'true');
    await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
    ConnectivityService.instance.markOffline('Standalone On-Device Mode');
    notifyListeners();
  }

  Future<void> _clearLocalSession() async {
    _accessToken = null;
    _refreshToken = null;
    _currentUser = null;
    _isOfflineMode = false;
    await _storage.delete(_keyAccessToken);
    await _storage.delete(_keyRefreshToken);
    await _storage.delete(_keyUserProfile);
    await _storage.delete(_keyOfflineMode);
    notifyListeners();
  }

  @visibleForTesting
  Future<void> setTestingSession({
    required String accessToken,
    required String refreshToken,
    required UserProfile user,
  }) async {
    _accessToken = accessToken;
    _refreshToken = refreshToken;
    _currentUser = user;
    notifyListeners();
  }

  /// Restore persisted session on app launch, validating or rotating via refresh token.
  Future<bool> restoreSession() async {
    try {
      await ApiConfig.init();
      _accessToken = await _storage.read(_keyAccessToken);
      _refreshToken = await _storage.read(_keyRefreshToken);
      final offlineFlag = await _storage.read(_keyOfflineMode);
      final rawProfile = await _storage.read(_keyUserProfile);
      if (rawProfile != null && rawProfile.isNotEmpty) {
        _currentUser = UserProfile.fromJson(jsonDecode(rawProfile) as Map<String, dynamic>);
      }

      if (offlineFlag == 'true' && _accessToken == null) {
        _isOfflineMode = true;
        _currentUser ??= const UserProfile(
          id: 'local_device',
          name: 'On-Device User',
          email: 'offline@device.local',
          role: 'OFFLINE',
          orgName: 'Standalone On-Device Mode',
          orgPlan: 'ON-DEVICE',
        );
        ConnectivityService.instance.markOffline('Standalone On-Device Mode');
        notifyListeners();
        return true;
      }

      if (_accessToken == null && _refreshToken == null) {
        return false;
      }

      if (_accessToken != null) {
        final meRes = await _client
            .get(
              Uri.parse(ApiConfig.meUrl),
              headers: {'Authorization': 'Bearer $_accessToken'},
            )
            .timeout(const Duration(seconds: 6));

        if (meRes.statusCode == 200) {
          ConnectivityService.instance.markOnline();
          final data = jsonDecode(meRes.body) as Map<String, dynamic>;
          if (data['authenticated'] == true && data['user'] != null) {
            _currentUser = UserProfile.fromJson(data['user'] as Map<String, dynamic>);
            await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
            notifyListeners();
            return true;
          }
        }
      }

      if (_refreshToken != null) {
        return await refreshSession();
      }
    } catch (_) {
      ConnectivityService.instance.markOffline('Session validation deferred (offline)');
      // Offline / unreachable: keep stored tokens ONLY if both accessToken & profile exist.
      if (_accessToken != null && _currentUser != null) {
        notifyListeners();
        return true;
      }
    }

    await _clearLocalSession();
    return false;
  }

  /// Single-flight refresh lock so parallel 401 responses never collide on rotated single-use tokens.
  Future<bool> refreshSession() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    final completer = Completer<bool>();
    _refreshCompleter = completer;

    try {
      final rt = _refreshToken ?? await _storage.read(_keyRefreshToken);
      if (rt == null || rt.isEmpty) {
        completer.complete(false);
        return false;
      }

      _refreshCallsCount++;
      await ApiConfig.init();
      final res = await _client
          .post(
            Uri.parse(ApiConfig.refreshUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'refreshToken': rt}),
          )
          .timeout(const Duration(seconds: 6));

      if (res.statusCode == 200) {
        ConnectivityService.instance.markOnline();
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
          completer.complete(true);
          return true;
        }
      }

      if (res.statusCode == 401 || res.statusCode == 403) {
        await _clearLocalSession();
      }
      completer.complete(false);
      return false;
    } catch (_) {
      ConnectivityService.instance.markOffline('Token refresh unavailable offline');
      completer.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  Map<String, dynamic> _tryDecodeJson(String body) {
    try {
      final decoded = jsonDecode(body);
      if (decoded is Map<String, dynamic>) return decoded;
    } catch (_) {}
    return <String, dynamic>{};
  }

  String _formatReachabilityMessage(String endpointUrl, Object err) {
    final host = ApiConfig.currentHost;
    if (host == ApiConfig.defaultEmulatorIp) {
      return 'Unable to reach $endpointUrl. "10.0.2.2" only works inside an Android Emulator—on a physical phone, open Server Settings and enter your PC Wi-Fi IP or use USB ADB reverse with "localhost".';
    }
    return 'Unable to reach NEXUS AI server at $endpointUrl ($err). Check your Server Settings and ensure port 3000 is reachable.';
  }

  Future<AuthResult> signIn(String email, String password) async {
    try {
      await ApiConfig.init();
      final response = await _client
          .post(
            Uri.parse(ApiConfig.loginUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'email': email.trim(), 'password': password}),
          )
          .timeout(const Duration(seconds: 10));

      final data = _tryDecodeJson(response.body);

      if (data['requires2fa'] == true && data['challengeToken'] != null) {
        return AuthResult(
          success: false,
          requires2fa: true,
          challengeToken: data['challengeToken'].toString(),
          message: (data['message'] ?? 'Verification code sent to your email.').toString(),
        );
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && data['success'] == true) {
        ConnectivityService.instance.markOnline();
        final token = data['token']?.toString() ?? '';
        final refresh = data['refreshToken']?.toString();
        final user =
            data['user'] != null ? UserProfile.fromJson(data['user'] as Map<String, dynamic>) : null;
        if (token.isNotEmpty && user != null) {
          await _persistSession(accessToken: token, refreshToken: refresh, user: user);
          return AuthResult(success: true, message: 'Signed in', user: user);
        }
      }

      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Sign in failed (HTTP ${response.statusCode}).').toString(),
      );
    } catch (e) {
      ConnectivityService.instance.markOffline('Authentication server unreachable: $e');
      return AuthResult(
        success: false,
        message: _formatReachabilityMessage(ApiConfig.loginUrl, e),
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
      final response = await _client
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
          .timeout(const Duration(seconds: 10));

      final data = _tryDecodeJson(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300 && data['success'] == true) {
        ConnectivityService.instance.markOnline();
        final token = data['token']?.toString() ?? '';
        final refresh = data['refreshToken']?.toString();
        final user =
            data['user'] != null ? UserProfile.fromJson(data['user'] as Map<String, dynamic>) : null;
        if (token.isNotEmpty && user != null) {
          await _persistSession(accessToken: token, refreshToken: refresh, user: user);
          return AuthResult(
            success: true,
            message: (data['message'] ?? 'Account created').toString(),
            user: user,
          );
        }
      }

      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Registration failed (HTTP ${response.statusCode}).').toString(),
      );
    } catch (e) {
      ConnectivityService.instance.markOffline('Network error during registration: $e');
      return AuthResult(
        success: false,
        message: _formatReachabilityMessage(ApiConfig.registerUrl, e),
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
      final res = await _client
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
      final res = await _client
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
            user: userMap != null
                ? UserProfile.fromJson(userMap)
                : (enableTwoFactor ? _currentUser?.copyWith(twoFactorEnabled: true) : _currentUser),
          );
        } else if (enableTwoFactor && _currentUser != null) {
          _currentUser = _currentUser!.copyWith(twoFactorEnabled: true);
          await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
          notifyListeners();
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

  Future<AuthResult> verifyEmail(String token) async {
    try {
      await ApiConfig.init();
      final uri = Uri.parse(ApiConfig.verifyEmailUrl).replace(queryParameters: {'token': token.trim()});
      final res = await _client.get(uri).timeout(const Duration(seconds: 8));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        if (_currentUser != null) {
          _currentUser = _currentUser!.copyWith(emailVerifiedAt: DateTime.now().toIso8601String());
          await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
          notifyListeners();
        }
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'Email verified successfully.').toString(),
          user: _currentUser,
        );
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Invalid or expired verification token.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error while verifying email.');
    }
  }

  Future<AuthResult> resendVerificationEmail() async {
    if (_accessToken == null || _accessToken!.isEmpty) {
      return const AuthResult(success: false, message: 'Sign in required to resend verification link.');
    }
    try {
      await ApiConfig.init();
      final res = await _client
          .post(
            Uri.parse(ApiConfig.verifyEmailUrl),
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $_accessToken',
            },
            body: jsonEncode({'action': 'resend'}),
          )
          .timeout(const Duration(seconds: 8));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        return AuthResult(
          success: true,
          message: (data['message'] ?? 'Verification email sent.').toString(),
        );
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Failed to send verification email.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Network error sending verification email.');
    }
  }

  Future<AuthResult> forgotPassword(String email) async {
    try {
      await ApiConfig.init();
      final res = await _client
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
      final res = await _client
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

  /// Fetch latest user profile from canonical /api/profile endpoint.
  Future<UserProfile?> fetchProfile() async {
    if (_accessToken == null) return _currentUser;
    try {
      await ApiConfig.init();
      final res = await _client
          .get(
            Uri.parse(ApiConfig.profileUrl),
            headers: {'Authorization': 'Bearer $_accessToken'},
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 401 && await refreshSession()) {
        return await fetchProfile();
      }
      if (res.statusCode == 200) {
        final json = jsonDecode(res.body) as Map<String, dynamic>;
        final data = json['data'] as Map<String, dynamic>?;
        if (data != null) {
          _currentUser = UserProfile.fromJson({
            ...data,
            'emailVerifiedAt': _currentUser?.emailVerifiedAt,
            'twoFactorEnabled': _currentUser?.twoFactorEnabled,
          });
          await _storage.write(_keyUserProfile, jsonEncode(_currentUser!.toJson()));
          notifyListeners();
          return _currentUser;
        }
      }
    } catch (_) {}
    return _currentUser;
  }

  /// Persist profile updates via PATCH /api/profile.
  Future<AuthResult> updateProfile({
    String? name,
    String? email,
    String? avatarUrl,
  }) async {
    if (_accessToken == null) {
      return const AuthResult(success: false, message: 'Authentication required.');
    }
    try {
      await ApiConfig.init();
      final res = await _client
          .patch(
            Uri.parse(ApiConfig.profileUrl),
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $_accessToken',
            },
            body: jsonEncode({
              if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
              if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
              if (avatarUrl != null) 'avatarUrl': avatarUrl,
            }),
          )
          .timeout(const Duration(seconds: 10));

      if (res.statusCode == 401 && await refreshSession()) {
        return await updateProfile(name: name, email: email, avatarUrl: avatarUrl);
      }

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true && data['data'] != null) {
        final updated = UserProfile.fromJson({
          ...(data['data'] as Map<String, dynamic>),
          'emailVerifiedAt': _currentUser?.emailVerifiedAt,
          'twoFactorEnabled': _currentUser?.twoFactorEnabled,
          '_count': {
            'conversations': _currentUser?.conversationsCount ?? 0,
            'agents': _currentUser?.agentsCount ?? 0,
            'workflows': _currentUser?.workflowsCount ?? 0,
            'uploadedFiles': _currentUser?.filesCount ?? 0,
          },
        });
        _currentUser = updated;
        await _storage.write(_keyUserProfile, jsonEncode(updated.toJson()));
        notifyListeners();
        return AuthResult(success: true, message: 'Profile saved to workspace.', user: updated);
      }
      return AuthResult(
        success: false,
        message: (data['error'] ?? 'Failed to update profile.').toString(),
      );
    } catch (_) {
      return const AuthResult(success: false, message: 'Unable to update profile while offline.');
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
      message: 'Stored session expired, revoked, or backend unreachable. Please sign in with your password.',
    );
  }

  Future<void> signOut({bool allSessions = false}) async {
    if (_isOfflineMode && _accessToken == null) {
      await _clearLocalSession();
      return;
    }
    try {
      await ApiConfig.init();
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (_accessToken != null) {
        headers['Authorization'] = 'Bearer $_accessToken';
      }
      await _client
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
