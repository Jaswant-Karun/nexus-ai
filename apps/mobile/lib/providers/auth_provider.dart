import 'package:flutter/foundation.dart';
import '../services/auth_service.dart';

class AuthProvider extends ChangeNotifier {
  AuthProvider() {
    AuthService.instance.addListener(_sync);
  }

  static final AuthProvider instance = AuthProvider();

  bool busy = false;
  String? error;

  bool get isAuthenticated => AuthService.instance.isAuthenticated;
  UserProfile? get user => AuthService.instance.currentUser;

  void _sync() => notifyListeners();

  Future<AuthResult> signIn(String email, String password) async {
    busy = true;
    error = null;
    notifyListeners();
    final res = await AuthService.instance.signIn(email, password);
    busy = false;
    if (!res.success && !res.requires2fa) error = res.message;
    notifyListeners();
    return res;
  }

  Future<AuthResult> signUp({
    required String name,
    required String email,
    required String password,
    String orgName = '',
  }) async {
    busy = true;
    error = null;
    notifyListeners();
    final res = await AuthService.instance.signUp(
      name: name,
      email: email,
      password: password,
      orgName: orgName,
    );
    busy = false;
    if (!res.success) error = res.message;
    notifyListeners();
    return res;
  }

  Future<void> signOut({bool allSessions = false}) async {
    busy = true;
    notifyListeners();
    await AuthService.instance.signOut(allSessions: allSessions);
    busy = false;
    notifyListeners();
  }

  @override
  void dispose() {
    AuthService.instance.removeListener(_sync);
    super.dispose();
  }
}
