import '../config/api_config.dart';
import 'api_service.dart';

class KgStats {
  final int totalEntities;
  final int totalRelationships;
  final int categoriesCount;
  final int sourcesCount;

  const KgStats({
    required this.totalEntities,
    required this.totalRelationships,
    required this.categoriesCount,
    required this.sourcesCount,
  });

  factory KgStats.fromJson(Map<String, dynamic> json) {
    return KgStats(
      totalEntities: (json['totalEntities'] as num?)?.toInt() ?? 0,
      totalRelationships: (json['totalRelationships'] as num?)?.toInt() ?? 0,
      categoriesCount: (json['categoriesCount'] as num?)?.toInt() ?? 0,
      sourcesCount: (json['sourcesCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class KgEntity {
  final String id;
  final String label;
  final String category;
  final String source;
  final double confidence;

  const KgEntity({
    required this.id,
    required this.label,
    required this.category,
    required this.source,
    required this.confidence,
  });

  factory KgEntity.fromJson(Map<String, dynamic> json) {
    return KgEntity(
      id: (json['id'] ?? '').toString(),
      label: (json['label'] ?? '').toString(),
      category: (json['category'] ?? 'concept').toString(),
      source: (json['source'] ?? 'user').toString(),
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.85,
    );
  }
}

class KgNeighborLink {
  final int hop;
  final String direction;
  final String predicate;
  final String source;
  final KgEntity entity;

  const KgNeighborLink({
    required this.hop,
    required this.direction,
    required this.predicate,
    required this.source,
    required this.entity,
  });

  factory KgNeighborLink.fromJson(Map<String, dynamic> json) {
    return KgNeighborLink(
      hop: (json['hop'] as num?)?.toInt() ?? 1,
      direction: (json['direction'] ?? 'outgoing').toString(),
      predicate: (json['predicate'] ?? 'related_to').toString(),
      source: (json['source'] ?? 'user').toString(),
      entity: KgEntity.fromJson((json['entity'] as Map<String, dynamic>?) ?? {}),
    );
  }
}

class KnowledgeGraphService {
  KnowledgeGraphService._();
  static final KnowledgeGraphService instance = KnowledgeGraphService._();

  Future<KgStats> getStats() async {
    final res = await ApiService.instance.get(ApiConfig.kgStatsUrl);
    return KgStats.fromJson(((res as Map<String, dynamic>)['data'] as Map<String, dynamic>?) ?? {});
  }

  Future<List<KgEntity>> listEntities({String? query}) async {
    final url = (query != null && query.trim().isNotEmpty)
        ? '${ApiConfig.kgEntitiesUrl}?q=${Uri.encodeQueryComponent(query.trim())}'
        : ApiConfig.kgEntitiesUrl;
    final res = await ApiService.instance.get(url);
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List).whereType<Map<String, dynamic>>().map(KgEntity.fromJson).toList();
    }
    return [];
  }

  Future<KgEntity> createEntity({
    required String label,
    required String category,
    String source = 'mobile',
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.kgEntitiesUrl,
      body: {
        'label': label,
        'category': category,
        'source': source,
      },
    );
    return KgEntity.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }

  Future<void> createRelationship({
    required String subjectId,
    required String predicate,
    required String objectId,
  }) async {
    await ApiService.instance.post(
      ApiConfig.kgRelationshipsUrl,
      body: {
        'subjectId': subjectId,
        'predicate': predicate,
        'objectId': objectId,
        'source': 'mobile',
      },
    );
  }

  Future<List<KgNeighborLink>> getNeighbors(String entityId, {int depth = 2}) async {
    final res = await ApiService.instance.get(ApiConfig.kgEntityNeighborsUrl(entityId, depth: depth));
    if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
      final list = (res['data'] as Map<String, dynamic>)['neighbors'];
      if (list is List) {
        return list.whereType<Map<String, dynamic>>().map(KgNeighborLink.fromJson).toList();
      }
    }
    return [];
  }
}
