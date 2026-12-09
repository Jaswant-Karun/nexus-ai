import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import 'auth_service.dart';

class ApiToken {
  final String id;
  final String name;
  final String prefix;
  final String? secret;
  final String scope;
  final String created;
  final String lastUsed;

  const ApiToken({
    required this.id,
    required this.name,
    required this.prefix,
    this.secret,
    required this.scope,
    required this.created,
    required this.lastUsed,
  });

  factory ApiToken.fromJson(Map<String, dynamic> json) {
    return ApiToken(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? 'API Access Token').toString(),
      prefix: (json['prefix'] ?? 'nx_live_****').toString(),
      secret: json['secret']?.toString(),
      scope: (json['scope'] ?? 'agents:execute').toString(),
      created: (json['created'] ?? '').toString(),
      lastUsed: (json['lastUsed'] ?? 'Never').toString(),
    );
  }
}

class TokenService {
  TokenService._();
  static final TokenService instance = TokenService._();

  Map<String, String> _authHeaders() {
    final token = AuthService.instance.token;
    return {
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<List<ApiToken>> getTokens() async {
    await ApiConfig.init();
    final response = await http
        .get(Uri.parse(ApiConfig.tokensUrl), headers: _authHeaders())
        .timeout(const Duration(seconds: 6));

    final data = jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode == 200 && data['success'] == true && data['tokens'] is List) {
      return (data['tokens'] as List)
          .map((e) => ApiToken.fromJson(e as Map<String, dynamic>))
          .toList();
    }
    throw Exception(data['error'] ?? 'Failed to fetch API tokens');
  }

  Future<ApiToken> generateToken({
    required String name,
    required String scope,
    int? expiresInDays,
  }) async {
    await ApiConfig.init();
    final response = await http
        .post(
          Uri.parse(ApiConfig.tokensUrl),
          headers: _authHeaders(),
          body: jsonEncode({
            'name': name,
            'scope': scope,
            if (expiresInDays != null && expiresInDays > 0) 'expiresInDays': expiresInDays,
          }),
        )
        .timeout(const Duration(seconds: 6));

    final data = jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode >= 200 && response.statusCode < 300 && data['success'] == true && data['token'] != null) {
      return ApiToken.fromJson(data['token'] as Map<String, dynamic>);
    }
    throw Exception(data['error'] ?? 'Failed to create API token');
  }

  Future<void> revokeToken(String id) async {
    await ApiConfig.init();
    final uri = Uri.parse('${ApiConfig.tokensUrl}?id=${Uri.encodeComponent(id)}');
    final response = await http.delete(uri, headers: _authHeaders()).timeout(const Duration(seconds: 6));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      throw Exception(data['error'] ?? 'Failed to revoke API token');
    }
  }
}
