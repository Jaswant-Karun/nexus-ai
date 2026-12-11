class ProjectSummaryModel {
  final String id;
  final String name;
  final String description;
  final String status;
  final int progress;
  final List<String> tags;
  final int tasksCount;
  final int memoriesCount;
  final int membersCount;
  final int conversationsCount;
  final int documentsCount;
  final int workflowsCount;
  final int executionsCount;
  final int reportsCount;
  final String role;
  final String ownerId;
  final String updatedAt;

  const ProjectSummaryModel({
    required this.id,
    required this.name,
    required this.description,
    required this.status,
    required this.progress,
    this.tags = const [],
    this.tasksCount = 0,
    this.memoriesCount = 0,
    this.membersCount = 0,
    this.conversationsCount = 0,
    this.documentsCount = 0,
    this.workflowsCount = 0,
    this.executionsCount = 0,
    this.reportsCount = 0,
    this.role = 'VIEWER',
    this.ownerId = '',
    this.updatedAt = '',
  });

  factory ProjectSummaryModel.fromJson(Map<String, dynamic> json) => ProjectSummaryModel(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        description: (json['description'] ?? json['desc'] ?? '').toString(),
        status: (json['status'] ?? 'Active').toString(),
        progress: (json['progress'] as num?)?.toInt() ?? 0,
        tags: ((json['tags'] as List?) ?? const []).map((e) => e.toString()).toList(),
        tasksCount: (json['tasksCount'] as num?)?.toInt() ?? 0,
        memoriesCount: (json['memoriesCount'] as num?)?.toInt() ?? 0,
        membersCount: (json['membersCount'] as num?)?.toInt() ?? 0,
        conversationsCount: (json['conversationsCount'] as num?)?.toInt() ?? 0,
        documentsCount: (json['documentsCount'] as num?)?.toInt() ?? 0,
        workflowsCount: (json['workflowsCount'] as num?)?.toInt() ?? 0,
        executionsCount: (json['executionsCount'] as num?)?.toInt() ?? 0,
        reportsCount: (json['reportsCount'] as num?)?.toInt() ?? 0,
        role: (json['role'] ?? json['myRole'] ?? 'VIEWER').toString(),
        ownerId: (json['ownerId'] ?? '').toString(),
        updatedAt: (json['updatedAt'] ?? json['updated'] ?? '').toString(),
      );
}

class ProjectTaskModel {
  final String id;
  final String projectId;
  final String title;
  final String description;
  final String status;
  final String priority;
  final String assigneeType;
  final String? assigneeName;

  const ProjectTaskModel({
    required this.id,
    required this.projectId,
    required this.title,
    this.description = '',
    required this.status,
    required this.priority,
    this.assigneeType = 'HUMAN',
    this.assigneeName,
  });

  factory ProjectTaskModel.fromJson(Map<String, dynamic> json) => ProjectTaskModel(
        id: (json['id'] ?? '').toString(),
        projectId: (json['projectId'] ?? '').toString(),
        title: (json['title'] ?? '').toString(),
        description: (json['description'] ?? '').toString(),
        status: (json['status'] ?? 'TODO').toString(),
        priority: (json['priority'] ?? 'MEDIUM').toString(),
        assigneeType: (json['assigneeType'] ?? 'HUMAN').toString(),
        assigneeName: json['assigneeName']?.toString(),
      );
}

class ProjectMemberModel {
  final String id;
  final String userId;
  final String name;
  final String email;
  final String role;

  const ProjectMemberModel({
    required this.id,
    required this.userId,
    required this.name,
    required this.email,
    required this.role,
  });

  factory ProjectMemberModel.fromJson(Map<String, dynamic> json) {
    final user = json['user'] as Map<String, dynamic>? ?? const {};
    return ProjectMemberModel(
      id: (json['id'] ?? '').toString(),
      userId: (json['userId'] ?? user['id'] ?? '').toString(),
      name: (user['name'] ?? user['email'] ?? '').toString(),
      email: (user['email'] ?? '').toString(),
      role: (json['role'] ?? 'VIEWER').toString(),
    );
  }
}

class ProjectActivityModel {
  final String id;
  final String actorName;
  final String action;
  final String summary;
  final String createdAt;

  const ProjectActivityModel({
    required this.id,
    required this.actorName,
    required this.action,
    required this.summary,
    required this.createdAt,
  });

  factory ProjectActivityModel.fromJson(Map<String, dynamic> json) => ProjectActivityModel(
        id: (json['id'] ?? '').toString(),
        actorName: (json['actorName'] ?? '').toString(),
        action: (json['action'] ?? '').toString(),
        summary: (json['summary'] ?? '').toString(),
        createdAt: (json['createdAt'] ?? '').toString(),
      );
}

class ProjectDetailModel {
  final String id;
  final String name;
  final String description;
  final String status;
  final int progress;
  final String myRole;
  final String ownerId;
  final List<ProjectTaskModel> tasks;
  final List<ProjectMemberModel> members;
  final List<ProjectActivityModel> activities;
  final List<Map<String, dynamic>> conversations;
  final List<Map<String, dynamic>> documents;
  final List<Map<String, dynamic>> workflows;
  final List<Map<String, dynamic>> executions;
  final List<Map<String, dynamic>> memories;
  final List<Map<String, dynamic>> reports;

  const ProjectDetailModel({
    required this.id,
    required this.name,
    required this.description,
    required this.status,
    required this.progress,
    required this.myRole,
    required this.ownerId,
    this.tasks = const [],
    this.members = const [],
    this.activities = const [],
    this.conversations = const [],
    this.documents = const [],
    this.workflows = const [],
    this.executions = const [],
    this.memories = const [],
    this.reports = const [],
  });

  factory ProjectDetailModel.fromJson(Map<String, dynamic> json) => ProjectDetailModel(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        description: (json['description'] ?? '').toString(),
        status: (json['status'] ?? 'Active').toString(),
        progress: (json['progress'] as num?)?.toInt() ?? 0,
        myRole: (json['myRole'] ?? 'VIEWER').toString(),
        ownerId: (json['ownerId'] ?? '').toString(),
        tasks: ((json['tasks'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ProjectTaskModel.fromJson)
            .toList(),
        members: ((json['members'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ProjectMemberModel.fromJson)
            .toList(),
        activities: ((json['activities'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ProjectActivityModel.fromJson)
            .toList(),
        conversations: ((json['conversations'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
        documents: ((json['documents'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
        workflows: ((json['workflows'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
        executions: ((json['executions'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
        memories: ((json['memories'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
        reports: ((json['reports'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(),
      );
}
