import 'package:flutter/foundation.dart';
import '../models/project.dart';
import '../services/project_service.dart';

class ProjectProvider extends ChangeNotifier {
  ProjectProvider();
  static final ProjectProvider instance = ProjectProvider();

  List<ProjectSummaryModel> projects = const [];
  bool loading = false;
  String? error;

  Future<void> refresh({String? query, String? status}) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      projects = await ProjectService.instance.listProjects(query: query, status: status);
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }
}
