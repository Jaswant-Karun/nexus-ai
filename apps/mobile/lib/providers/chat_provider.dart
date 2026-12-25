import 'package:flutter/foundation.dart';
import '../services/chat_service.dart';

class ChatProvider extends ChangeNotifier {
  ChatProvider();
  static final ChatProvider instance = ChatProvider();

  final ChatService _service = ChatService();
  List<Map<String, dynamic>> conversations = const [];
  bool loadingConversations = false;
  String? error;

  Future<void> refreshConversations({String search = '', bool archived = false}) async {
    loadingConversations = true;
    error = null;
    notifyListeners();
    try {
      conversations = await _service.listConversations(search: search, archived: archived);
    } catch (e) {
      error = e.toString();
    } finally {
      loadingConversations = false;
      notifyListeners();
    }
  }
}
