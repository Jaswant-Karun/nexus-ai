import 'package:flutter/foundation.dart';
import '../models/report.dart';
import '../services/report_service.dart';

class ReportProvider extends ChangeNotifier {
  ReportProvider();
  static final ReportProvider instance = ReportProvider();

  List<ReportSummaryModel> reports = const [];
  bool loading = false;
  String? error;

  Future<void> refresh({
    String? query,
    String? status,
    String? projectId,
    bool archived = false,
  }) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      reports = await ReportService.instance.listReports(
        query: query,
        status: status,
        projectId: projectId,
        archived: archived,
      );
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }
}
