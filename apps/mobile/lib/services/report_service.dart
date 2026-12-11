import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import '../models/report.dart';
import 'api_service.dart';

class ReportService {
  ReportService._();
  static final ReportService instance = ReportService._();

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

  Future<List<ReportSummaryModel>> listReports({
    String? query,
    String? status,
    String? projectId,
    bool archived = false,
  }) async {
    final qp = <String, String>{};
    if (query != null && query.trim().isNotEmpty) qp['q'] = query.trim();
    if (status != null && status.isNotEmpty && status != 'ALL') qp['status'] = status;
    if (projectId != null && projectId.isNotEmpty) qp['projectId'] = projectId;
    if (archived) qp['archived'] = 'true';
    final uri = Uri.parse(ApiConfig.reportsUrl).replace(queryParameters: qp.isEmpty ? null : qp);
    final res = await ApiService.instance.get(uri.toString());
    return _unwrapList(res).map(ReportSummaryModel.fromJson).toList();
  }

  Future<ReportDetailModel> getReport(String id) async {
    final res = await ApiService.instance.get(ApiConfig.reportDetailUrl(id));
    return ReportDetailModel.fromJson(_unwrapMap(res));
  }

  Future<ReportDetailModel> createReport({
    required String title,
    String type = 'Project Audit',
    String status = 'PUBLISHED',
    String? projectId,
    String? prompt,
    String? awseExecutionId,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.reportsUrl,
      body: {
        'title': title,
        'type': type,
        'status': status,
        if (projectId != null && projectId.isNotEmpty) 'projectId': projectId,
        if (prompt != null && prompt.isNotEmpty) 'prompt': prompt,
        if (awseExecutionId != null && awseExecutionId.isNotEmpty) 'awseExecutionId': awseExecutionId,
      },
      timeout: const Duration(seconds: 45),
    );
    return ReportDetailModel.fromJson(_unwrapMap(res));
  }

  Future<ReportDetailModel> updateReport(
    String id, {
    String? title,
    String? status,
    String? summary,
    String? contentMarkdown,
    String? changelog,
  }) async {
    final res = await ApiService.instance.patch(
      ApiConfig.reportDetailUrl(id),
      body: {
        if (title != null) 'title': title,
        if (status != null) 'status': status,
        if (summary != null) 'summary': summary,
        if (contentMarkdown != null) 'contentMarkdown': contentMarkdown,
        if (changelog != null) 'changelog': changelog,
      },
    );
    return ReportDetailModel.fromJson(_unwrapMap(res));
  }

  Future<void> deleteReport(String id) async {
    await ApiService.instance.delete(ApiConfig.reportDetailUrl(id));
  }

  Future<void> restoreVersion(String reportId, int version) async {
    await ApiService.instance.post(
      ApiConfig.reportVersionRestoreUrl(reportId, version),
      body: const {},
    );
  }

  Future<ReportShareModel> createShare(
    String reportId, {
    String? email,
    String accessLevel = 'VIEW',
    bool isPublicLink = false,
    int expiresInHours = 72,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.reportShareUrl(reportId),
      body: {
        if (email != null && email.isNotEmpty) 'email': email,
        'accessLevel': accessLevel,
        'isPublicLink': isPublicLink,
        'expiresInHours': expiresInHours,
      },
    );
    return ReportShareModel.fromJson(_unwrapMap(res));
  }

  Future<void> revokeShare(String reportId, String shareId) async {
    await ApiService.instance.delete(
      '${ApiConfig.reportShareUrl(reportId)}?shareId=${Uri.encodeComponent(shareId)}',
    );
  }

  Future<List<int>> downloadExportBytes(String reportId, {String format = 'pdf'}) async {
    await ApiConfig.init();
    final res = await http
        .get(
          Uri.parse(ApiConfig.reportExportUrl(reportId, format: format)),
          headers: ApiService.instance.buildHeaders(),
        )
        .timeout(const Duration(seconds: 25));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw ApiException('Export failed (HTTP ${res.statusCode})', statusCode: res.statusCode);
    }
    return res.bodyBytes;
  }
}
