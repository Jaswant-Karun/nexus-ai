import '../config/api_config.dart';
import '../models/project.dart';
import 'api_service.dart';

class ProjectService {
  ProjectService._();
  static final ProjectService instance = ProjectService._();

  Map<String, dynamic> _unwrapMap(dynamic res) {
    if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
      return res['data'] as Map<String, dynamic>;
    }
    return res is Map<String, dynamic> ? res : const {};
  }

  List<Map<String, dynamic>> _unwrapList(dynamic res) {
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List).whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }

  Future<List<ProjectSummaryModel>> listProjects({String? query, String? status}) async {
    final qp = <String, String>{};
    if (query != null && query.trim().isNotEmpty) qp['q'] = query.trim();
    if (status != null && status.isNotEmpty && status != 'all') qp['status'] = status;
    final uri = Uri.parse(ApiConfig.projectsUrl).replace(queryParameters: qp.isEmpty ? null : qp);
    final res = await ApiService.instance.get(uri.toString());
    return _unwrapList(res).map(ProjectSummaryModel.fromJson).toList();
  }

  Future<ProjectDetailModel> getProject(String id) async {
    final res = await ApiService.instance.get(ApiConfig.projectDetailUrl(id));
    return ProjectDetailModel.fromJson(_unwrapMap(res));
  }

  Future<ProjectSummaryModel> createProject({
    required String name,
    String description = '',
    String status = 'Active',
    String? awseExecutionId,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.projectsUrl,
      body: {
        'name': name,
        'description': description,
        'status': status,
        if (awseExecutionId != null && awseExecutionId.isNotEmpty) 'awseExecutionId': awseExecutionId,
      },
    );
    return ProjectSummaryModel.fromJson(_unwrapMap(res));
  }

  Future<void> updateProject(
    String id, {
    String? name,
    String? description,
    String? status,
    int? progress,
  }) async {
    await ApiService.instance.patch(
      ApiConfig.projectDetailUrl(id),
      body: {
        if (name != null) 'name': name,
        if (description != null) 'description': description,
        if (status != null) 'status': status,
        if (progress != null) 'progress': progress,
      },
    );
  }

  Future<void> deleteProject(String id) async {
    await ApiService.instance.delete(ApiConfig.projectDetailUrl(id));
  }

  Future<void> createTask(
    String projectId, {
    required String title,
    String priority = 'MEDIUM',
  }) async {
    await ApiService.instance.post(
      ApiConfig.projectTasksUrl(projectId),
      body: {'title': title, 'priority': priority},
    );
  }

  Future<void> updateTaskStatus(String projectId, String taskId, String status) async {
    await ApiService.instance.patch(
      ApiConfig.projectTaskDetailUrl(projectId, taskId),
      body: {'status': status},
    );
  }

  Future<void> deleteTask(String projectId, String taskId) async {
    await ApiService.instance.delete(ApiConfig.projectTaskDetailUrl(projectId, taskId));
  }

  Future<void> addMember(String projectId, String email, String role) async {
    await ApiService.instance.post(
      ApiConfig.projectMembersUrl(projectId),
      body: {'email': email, 'role': role},
    );
  }

  Future<void> removeMember(String projectId, String userId) async {
    await ApiService.instance.delete(
      '${ApiConfig.projectMembersUrl(projectId)}?userId=${Uri.encodeComponent(userId)}',
    );
  }

  Future<void> addProjectMemory(String projectId, String key, String content) async {
    await ApiService.instance.post(
      ApiConfig.projectLinkUrl(projectId),
      body: {'type': 'memory', 'key': key, 'content': content},
    );
  }
}
