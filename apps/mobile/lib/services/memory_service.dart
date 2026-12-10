import '../config/api_config.dart';
import 'api_service.dart';

class MobileMemoryItem {
  final String id;
  final String content;
  final String scope;
  final int importance;
  final bool approved;
  final bool enabled;
  final String? projectId;
  final String? projectName;
  final String? expiresAt;
  final String createdAt;

  const MobileMemoryItem({
    required this.id,
    required this.content,
    required this.scope,
    required this.importance,
    required this.approved,
    required this.enabled,
    this.projectId,
    this.projectName,
    this.expiresAt,
    required this.createdAt,
  });

  factory MobileMemoryItem.fromJson(Map<String, dynamic> json) {
    final proj = json['project'];
    return MobileMemoryItem(
      id: (json['id'] ?? '').toString(),
      content: (json['content'] ?? '').toString(),
      scope: (json['scope'] ?? 'conversation').toString(),
      importance: (json['importance'] as num?)?.toInt() ?? 5,
      approved: json['approved'] != false,
      enabled: json['enabled'] != false,
      projectId: json['projectId']?.toString(),
      projectName: proj is Map ? proj['name']?.toString() : null,
      expiresAt: json['expiresAt']?.toString(),
      createdAt: (json['createdAt'] ?? '').toString(),
    );
  }
}

class MobileMemoryPolicy {
  final bool memoryEnabled;
  final bool autoApproveLongTerm;
  final bool semanticSearchEnabled;
  final int shortTermTtlHours;
  final int workingTtlHours;
  final int longTermRetentionDays;
  final int agentContextRetentionDays;
  final int projectRetentionDays;

  const MobileMemoryPolicy({
    required this.memoryEnabled,
    required this.autoApproveLongTerm,
    required this.semanticSearchEnabled,
    required this.shortTermTtlHours,
    required this.workingTtlHours,
    required this.longTermRetentionDays,
    required this.agentContextRetentionDays,
    required this.projectRetentionDays,
  });

  factory MobileMemoryPolicy.fromJson(Map<String, dynamic> json) {
    return MobileMemoryPolicy(
      memoryEnabled: json['memoryEnabled'] != false,
      autoApproveLongTerm: json['autoApproveLongTerm'] == true,
      semanticSearchEnabled: json['semanticSearchEnabled'] != false,
      shortTermTtlHours: (json['shortTermTtlHours'] as num?)?.toInt() ?? 24,
      workingTtlHours: (json['workingTtlHours'] as num?)?.toInt() ?? 4,
      longTermRetentionDays: (json['longTermRetentionDays'] as num?)?.toInt() ?? 90,
      agentContextRetentionDays: (json['agentContextRetentionDays'] as num?)?.toInt() ?? 30,
      projectRetentionDays: (json['projectRetentionDays'] as num?)?.toInt() ?? 180,
    );
  }
}

class MobileProjectSummary {
  final String id;
  final String name;
  final String role;

  const MobileProjectSummary({required this.id, required this.name, required this.role});

  factory MobileProjectSummary.fromJson(Map<String, dynamic> json) {
    return MobileProjectSummary(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      role: (json['role'] ?? 'VIEWER').toString(),
    );
  }
}

class MemoryService {
  MemoryService._();
  static final MemoryService instance = MemoryService._();

  Future<List<MobileProjectSummary>> listProjects() async {
    final res = await ApiService.instance.get(ApiConfig.projectsUrl);
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map<String, dynamic>>()
          .map(MobileProjectSummary.fromJson)
          .toList();
    }
    return [];
  }

  Future<({List<MobileMemoryItem> items, MobileMemoryPolicy? policy})> listMemories({
    String? scope,
    String? projectId,
  }) async {
    final params = <String>[];
    if (scope != null && scope != 'all') params.add('scope=${Uri.encodeQueryComponent(scope)}');
    if (projectId != null && projectId.isNotEmpty) {
      params.add('projectId=${Uri.encodeQueryComponent(projectId)}');
    }
    final url = params.isEmpty ? ApiConfig.memoryUrl : '${ApiConfig.memoryUrl}?${params.join('&')}';
    final res = await ApiService.instance.get(url);
    if (res is Map<String, dynamic>) {
      final list = res['data'] is List
          ? (res['data'] as List)
              .whereType<Map<String, dynamic>>()
              .map(MobileMemoryItem.fromJson)
              .toList()
          : <MobileMemoryItem>[];
      final policyJson = res['policy'];
      final policy = policyJson is Map<String, dynamic> ? MobileMemoryPolicy.fromJson(policyJson) : null;
      return (items: list, policy: policy);
    }
    return (items: <MobileMemoryItem>[], policy: null);
  }

  Future<List<MobileMemoryItem>> searchMemories(String query, {String? projectId}) async {
    final res = await ApiService.instance.post(
      ApiConfig.memorySearchUrl,
      body: {
        'query': query,
        if (projectId != null && projectId.isNotEmpty) 'projectId': projectId,
      },
    );
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map<String, dynamic>>()
          .map(MobileMemoryItem.fromJson)
          .toList();
    }
    return [];
  }

  Future<MobileMemoryItem> createMemory({
    required String content,
    required String scope,
    int importance = 6,
    String? projectId,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.memoryUrl,
      body: {
        'content': content,
        'scope': scope,
        'importance': importance,
        if (projectId != null && projectId.isNotEmpty) 'projectId': projectId,
      },
    );
    return MobileMemoryItem.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }

  Future<MobileMemoryItem> updateMemory(
    String id, {
    String? content,
    bool? approved,
    bool? enabled,
  }) async {
    final res = await ApiService.instance.patch(
      ApiConfig.memoryUrl,
      body: {
        'id': id,
        if (content != null) 'content': content,
        if (approved != null) 'approved': approved,
        if (enabled != null) 'enabled': enabled,
      },
    );
    return MobileMemoryItem.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }

  Future<void> deleteMemory(String id) async {
    await ApiService.instance.delete('${ApiConfig.memoryUrl}?id=${Uri.encodeQueryComponent(id)}');
  }

  Future<MobileMemoryPolicy> updatePolicy({
    bool? memoryEnabled,
    bool? autoApproveLongTerm,
    bool? semanticSearchEnabled,
    int? shortTermTtlHours,
    int? workingTtlHours,
    int? longTermRetentionDays,
  }) async {
    final res = await ApiService.instance.put(
      ApiConfig.memoryPolicyUrl,
      body: {
        if (memoryEnabled != null) 'memoryEnabled': memoryEnabled,
        if (autoApproveLongTerm != null) 'autoApproveLongTerm': autoApproveLongTerm,
        if (semanticSearchEnabled != null) 'semanticSearchEnabled': semanticSearchEnabled,
        if (shortTermTtlHours != null) 'shortTermTtlHours': shortTermTtlHours,
        if (workingTtlHours != null) 'workingTtlHours': workingTtlHours,
        if (longTermRetentionDays != null) 'longTermRetentionDays': longTermRetentionDays,
      },
    );
    return MobileMemoryPolicy.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }
}
