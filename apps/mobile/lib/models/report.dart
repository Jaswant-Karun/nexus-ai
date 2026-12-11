class ReportMetricModel {
  final String label;
  final String value;
  final String? trend;

  const ReportMetricModel({
    required this.label,
    required this.value,
    this.trend,
  });

  factory ReportMetricModel.fromJson(Map<String, dynamic> json) => ReportMetricModel(
        label: (json['label'] ?? '').toString(),
        value: (json['value'] ?? '').toString(),
        trend: json['trend']?.toString(),
      );
}

class ReportSectionModel {
  final String heading;
  final String content;
  final List<ReportMetricModel> metrics;

  const ReportSectionModel({
    required this.heading,
    required this.content,
    this.metrics = const [],
  });

  factory ReportSectionModel.fromJson(Map<String, dynamic> json) => ReportSectionModel(
        heading: (json['heading'] ?? 'Section').toString(),
        content: (json['content'] ?? '').toString(),
        metrics: ((json['metrics'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ReportMetricModel.fromJson)
            .toList(),
      );
}

class ReportVersionModel {
  final String id;
  final int version;
  final String title;
  final String? changelog;
  final String createdAt;

  const ReportVersionModel({
    required this.id,
    required this.version,
    required this.title,
    this.changelog,
    required this.createdAt,
  });

  factory ReportVersionModel.fromJson(Map<String, dynamic> json) => ReportVersionModel(
        id: (json['id'] ?? '').toString(),
        version: (json['version'] as num?)?.toInt() ?? 1,
        title: (json['title'] ?? '').toString(),
        changelog: json['changelog']?.toString(),
        createdAt: (json['createdAt'] ?? '').toString(),
      );
}

class ReportShareModel {
  final String id;
  final String? sharedWithEmail;
  final String accessLevel;
  final String? shareToken;
  final bool isPublicLink;
  final String? expiresAt;

  const ReportShareModel({
    required this.id,
    this.sharedWithEmail,
    required this.accessLevel,
    this.shareToken,
    required this.isPublicLink,
    this.expiresAt,
  });

  factory ReportShareModel.fromJson(Map<String, dynamic> json) {
    final user = json['sharedWithUser'] as Map<String, dynamic>?;
    return ReportShareModel(
      id: (json['id'] ?? '').toString(),
      sharedWithEmail: (user?['email'] ?? json['sharedWithEmail'])?.toString(),
      accessLevel: (json['accessLevel'] ?? 'VIEW').toString(),
      shareToken: json['shareToken']?.toString(),
      isPublicLink: json['isPublicLink'] == true,
      expiresAt: json['expiresAt']?.toString(),
    );
  }
}

class ReportSummaryModel {
  final String id;
  final String title;
  final String type;
  final String status;
  final String summary;
  final List<String> tags;
  final int version;
  final String? projectId;
  final String? projectName;
  final String author;
  final String updatedAt;

  const ReportSummaryModel({
    required this.id,
    required this.title,
    required this.type,
    required this.status,
    required this.summary,
    this.tags = const [],
    required this.version,
    this.projectId,
    this.projectName,
    required this.author,
    required this.updatedAt,
  });

  factory ReportSummaryModel.fromJson(Map<String, dynamic> json) => ReportSummaryModel(
        id: (json['id'] ?? '').toString(),
        title: (json['title'] ?? '').toString(),
        type: (json['type'] ?? 'General').toString(),
        status: (json['status'] ?? 'DRAFT').toString(),
        summary: (json['summary'] ?? '').toString(),
        tags: ((json['tags'] as List?) ?? const []).map((e) => e.toString()).toList(),
        version: (json['version'] as num?)?.toInt() ?? 1,
        projectId: json['projectId']?.toString(),
        projectName: json['projectName']?.toString(),
        author: (json['author'] ?? json['authorName'] ?? 'Author').toString(),
        updatedAt: (json['updatedAt'] ?? json['date'] ?? '').toString(),
      );
}

class ReportDetailModel extends ReportSummaryModel {
  final String contentMarkdown;
  final String myAccessLevel;
  final List<ReportSectionModel> sections;
  final List<ReportVersionModel> versions;
  final List<ReportShareModel> shares;

  const ReportDetailModel({
    required super.id,
    required super.title,
    required super.type,
    required super.status,
    required super.summary,
    super.tags = const [],
    required super.version,
    super.projectId,
    super.projectName,
    required super.author,
    required super.updatedAt,
    required this.contentMarkdown,
    required this.myAccessLevel,
    this.sections = const [],
    this.versions = const [],
    this.shares = const [],
  });

  factory ReportDetailModel.fromJson(Map<String, dynamic> json) {
    final base = ReportSummaryModel.fromJson(json);
    return ReportDetailModel(
      id: base.id,
      title: base.title,
      type: base.type,
      status: base.status,
      summary: base.summary,
      tags: base.tags,
      version: base.version,
      projectId: base.projectId,
      projectName: base.projectName,
      author: base.author,
      updatedAt: base.updatedAt,
      contentMarkdown: (json['contentMarkdown'] ?? '').toString(),
      myAccessLevel: (json['myAccessLevel'] ?? 'VIEW').toString(),
      sections: ((json['sections'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ReportSectionModel.fromJson)
          .toList(),
      versions: ((json['versions'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ReportVersionModel.fromJson)
          .toList(),
      shares: ((json['shares'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ReportShareModel.fromJson)
          .toList(),
    );
  }
}
