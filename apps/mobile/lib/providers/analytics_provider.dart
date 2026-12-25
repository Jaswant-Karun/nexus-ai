import 'package:flutter/foundation.dart';
import '../services/analytics_service.dart';

class AnalyticsProvider extends ChangeNotifier {
  AnalyticsProvider();
  static final AnalyticsProvider instance = AnalyticsProvider();

  PlatformAnalyticsData? report;
  String range = '30d';
  bool loading = false;
  String? error;

  Future<void> refresh({String? nextRange}) async {
    if (nextRange != null) range = nextRange;
    loading = true;
    error = null;
    notifyListeners();
    try {
      report = await AnalyticsService.instance.fetchDashboardOverview(range: range);
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }
}
