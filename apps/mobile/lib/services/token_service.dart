import '../config/api_config.dart';
import 'api_service.dart';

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

  Future<List<ApiToken>> getTokens() async {
    final data = await ApiService.instance.get(ApiConfig.tokensUrl);
    if (data is Map<String, dynamic> && data['tokens'] is List) {
      return (data['tokens'] as List)
          .whereType<Map<String, dynamic>>()
          .map(ApiToken.fromJson)
          .toList();
    }
    return const [];
  }

  Future<ApiToken> generateToken({
    required String name,
    required String scope,
    int? expiresInDays,
  }) async {
    final data = await ApiService.instance.post(
      ApiConfig.tokensUrl,
      body: {
        'name': name,
        'scope': scope,
        if (expiresInDays != null && expiresInDays > 0) 'expiresInDays': expiresInDays,
      },
      timeout: const Duration(seconds: 12),
    );
    if (data is Map<String, dynamic> && data['token'] is Map<String, dynamic>) {
      return ApiToken.fromJson(data['token'] as Map<String, dynamic>);
    }
    throw const ApiException('Failed to create API token');
  }

  Future<void> revokeToken(String id) async {
    final uri = Uri.parse(ApiConfig.tokensUrl).replace(queryParameters: {'id': id});
    await ApiService.instance.delete(uri.toString());
  }
}
