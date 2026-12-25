import 'package:flutter/foundation.dart';
import '../config/api_config.dart';

enum NetworkReachability {
  unknown,
  checking,
  online,
  degraded,
  offline,
}

class ConnectivityService extends ChangeNotifier {
  ConnectivityService._();
  static final ConnectivityService instance = ConnectivityService._();

  NetworkReachability _state = NetworkReachability.unknown;
  String _statusLabel = 'Checking backend connectivity...';
  String? _backendType;
  int? _latencyMs;
  DateTime? _lastCheckedAt;
  bool _probing = false;

  NetworkReachability get state => _state;
  bool get isOnline => _state == NetworkReachability.online || _state == NetworkReachability.degraded;
  bool get isOffline => _state == NetworkReachability.offline;
  bool get isChecking => _probing || _state == NetworkReachability.checking;
  String get statusLabel => _statusLabel;
  String? get backendType => _backendType;
  int? get latencyMs => _latencyMs;
  DateTime? get lastCheckedAt => _lastCheckedAt;

  void markOnline({int? latencyMs, String? backendType, String? detail}) {
    final nextLatency = latencyMs ?? _latencyMs;
    final unchanged = _state == NetworkReachability.online &&
        _latencyMs == nextLatency &&
        (detail == null || _statusLabel == detail);
    _state = NetworkReachability.online;
    _latencyMs = nextLatency;
    if (backendType != null) _backendType = backendType;
    _lastCheckedAt = DateTime.now();
    _statusLabel = detail ??
        (nextLatency != null ? 'Online (${nextLatency}ms)' : 'Connected to NEXUS Backend');
    if (!unchanged) notifyListeners();
  }

  void markOffline([String? reason]) {
    final nextLabel = reason ?? 'Offline · Network or backend unreachable';
    final unchanged = _state == NetworkReachability.offline && _statusLabel == nextLabel;
    _state = NetworkReachability.offline;
    _lastCheckedAt = DateTime.now();
    _statusLabel = nextLabel;
    if (!unchanged) notifyListeners();
  }

  Future<bool> probe([String? candidateHost]) async {
    if (_probing) return isOnline;
    _probing = true;
    if (_state == NetworkReachability.unknown) {
      _state = NetworkReachability.checking;
      _statusLabel = 'Probing NEXUS Backend...';
      notifyListeners();
    }

    try {
      await ApiConfig.init();
      final res = await ApiConfig.testConnection(candidateHost);
      final ok = res['success'] == true;
      _latencyMs = res['latencyMs'] as int?;
      _backendType = res['type']?.toString();
      _lastCheckedAt = DateTime.now();

      if (ok) {
        _state = NetworkReachability.online;
        _statusLabel =
            '${res['environment'] ?? 'dev'} · Online (${_latencyMs ?? 0}ms)';
      } else {
        _state = NetworkReachability.offline;
        _statusLabel = (res['message'] ?? 'Backend unreachable').toString();
      }
      return ok;
    } catch (e) {
      _state = NetworkReachability.offline;
      _lastCheckedAt = DateTime.now();
      _statusLabel = 'Offline: $e';
      return false;
    } finally {
      _probing = false;
      notifyListeners();
    }
  }
}
