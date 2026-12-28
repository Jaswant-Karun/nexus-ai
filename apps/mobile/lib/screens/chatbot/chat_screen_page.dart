import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown/flutter_markdown.dart';

import '../../config/api_config.dart';
import '../../core/snapdragon_ai_service.dart';
import '../../services/ai_service.dart';
import '../settings/snapdragon_lab_screen.dart';
import '../../services/auth_service.dart';
import '../../services/chat_service.dart';
import '../../services/connectivity_service.dart';
import '../../services/file_transfer_service.dart';
import '../../services/preferences_service.dart';
import '../../services/streak_service.dart';
import '../../widgets/nexus_state_views.dart';

class ChatScreenPage extends StatefulWidget {
  final String? initialConversationId;

  const ChatScreenPage({super.key, this.initialConversationId});

  @override
  State<ChatScreenPage> createState() => _ChatScreenPageState();
}

class _ChatScreenPageState extends State<ChatScreenPage>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  final _scaffoldKey = GlobalKey<ScaffoldState>();
  final _inputController = TextEditingController();
  final _scrollController = ScrollController();
  final _searchHistoryController = TextEditingController();
  final _chatService = ChatService();
  final _sessionId = 'mobile-${DateTime.now().millisecondsSinceEpoch}';

  String? _activeConversationId;
  String _activeTitle = 'New Conversation';
  String _selectedModel = 'auto';
  bool _useMemory = true;
  bool _useRetrieval = true;
  bool _privacyShield = false;
  bool _serverOnline = false;
  bool _forceOfflineMode = false;
  String _serverStatusText = 'Checking server...';
  int? _serverLatencyMs;

  bool _isSending = false;
  bool _uploadingAttachment = false;
  String? _liveStatus;

  // Conversation drawer state
  List<Map<String, dynamic>> _conversations = [];
  bool _loadingConversations = false;
  bool _archivedView = false;
  String _historySearch = '';

  List<Map<String, String>> _modelOptions = [
    {'id': 'auto', 'label': 'Nexus Auto'},
    {'id': 'NEXUS ML-Core', 'label': 'On-Device Ref (Offline)'},
  ];

  final List<Map<String, dynamic>> _pendingAttachments = [];

  final List<_ChatMessage> _messages = [
    const _ChatMessage(
      '''## Welcome to NEXUS AI Workspace
Ask questions, attach files or snippets, and choose **Nexus Auto** or any configured model.

- Conversations, attachments, feedback, and memory persist across devices when signed in.
- Toggle **Memory** or **Citations** below anytime.''',
      false,
      model: 'NEXUS AI',
    ),
  ];

  final _starters = [
    'Compare Gemini 2.5 Flash, Claude Sonnet, and GPT-4o in a table',
    'Write a Python FastAPI endpoint with retry & timeout handling',
    'Summarize how hybrid PostgreSQL + Qdrant retrieval works',
  ];

  static const _blue = Color(0xff4f52ea);
  static const _darkBg = Color(0xff090d16);

  @override
  void initState() {
    super.initState();
    _initPreferencesAndServer();
  }

  Future<void> _initPreferencesAndServer() async {
    final prefModel = await PreferencesService.instance.getDefaultModel();
    final prefMemory = await PreferencesService.instance.getUseMemory();
    final prefRetrieval = await PreferencesService.instance.getUseRetrieval();
    if (mounted) {
      setState(() {
        _selectedModel = prefModel;
        _useMemory = prefMemory;
        _useRetrieval = prefRetrieval;
      });
    }
    if (AuthService.instance.isOfflineMode) {
      if (mounted) {
        setState(() {
          _forceOfflineMode = true;
          _selectedModel = 'NEXUS ML-Core';
          _serverOnline = false;
          _serverStatusText = 'On-Device Reference (Standalone Mode)';
        });
      }
      return;
    }
    await _checkServerStatus();
    if (widget.initialConversationId != null && widget.initialConversationId!.isNotEmpty) {
      await _selectConversation(widget.initialConversationId!);
    }
  }

  @override
  void dispose() {
    _inputController.dispose();
    _scrollController.dispose();
    _searchHistoryController.dispose();
    _chatService.dispose();
    super.dispose();
  }

  Future<void> _checkServerStatus() async {
    final ok = await ConnectivityService.instance.probe();
    if (!mounted) return;
    setState(() {
      _serverOnline = ok;
      _serverLatencyMs = ConnectivityService.instance.latencyMs;
      if (_forceOfflineMode) {
        _serverStatusText = 'On-Device Reference (Offline)';
      } else if (_serverOnline) {
        _serverStatusText = 'Online (${_serverLatencyMs ?? 0}ms)';
      } else {
        _serverStatusText = 'Offline · Network required for Cloud AI';
      }
    });
    if (_serverOnline) {
      await Future.wait([
        _loadModelCatalog(),
        _loadConversations(),
      ]);
    }
  }

  Future<void> _loadModelCatalog() async {
    try {
      final catalog = await AiService.instance.getModelCatalog();
      final providers = (catalog['providers'] as List?) ?? const [];
      final verified = <Map<String, String>>[
        {'id': 'auto', 'label': 'Nexus Auto'},
      ];
      for (final rawProv in providers) {
        if (rawProv is! Map || rawProv['available'] != true) continue;
        final provModels = (rawProv['models'] as List?) ?? const [];
        for (final rawModel in provModels) {
          if (rawModel is! Map) continue;
          final id = (rawModel['id'] ?? '').toString().trim();
          final name = (rawModel['name'] ?? id).toString().trim();
          if (id.isNotEmpty && !verified.any((m) => m['id'] == id)) {
            verified.add({'id': id, 'label': name});
          }
        }
      }
      verified.add({'id': 'NEXUS ML-Core', 'label': 'On-Device Ref (Offline)'});
      if (!mounted) return;
      setState(() {
        _modelOptions = verified;
        if (!verified.any((m) => m['id'] == _selectedModel)) {
          _selectedModel = 'auto';
        }
      });
    } catch (_) {}
  }

  Future<void> _loadConversations() async {
    if (AuthService.instance.token == null) return;
    setState(() => _loadingConversations = true);
    try {
      final list = await _chatService.listConversations(
        search: _historySearch,
        archived: _archivedView,
      );
      if (!mounted) return;
      setState(() => _conversations = list);
    } catch (_) {
      // Keep existing list on transient error
    } finally {
      if (mounted) setState(() => _loadingConversations = false);
    }
  }

  Future<void> _selectConversation(String id) async {
    Navigator.of(context).maybePop();
    try {
      final conv = await _chatService.getConversation(id);
      final rawMsgs = (conv['messages'] as List?) ?? const [];
      final loaded = rawMsgs
          .whereType<Map<String, dynamic>>()
          .where((m) => m['role'] == 'user' || m['role'] == 'assistant')
          .map((m) {
        final atts = (m['attachments'] as List?)
                ?.whereType<Map<String, dynamic>>()
                .toList() ??
            const [];
        final cites = (m['citations'] as List?)
                ?.whereType<Map<String, dynamic>>()
                .toList() ??
            const [];
        return _ChatMessage(
          (m['content'] ?? '').toString(),
          m['role'] == 'user',
          id: m['id']?.toString(),
          model: m['model']?.toString(),
          provider: m['provider']?.toString(),
          tokensUsed: m['tokensUsed'] is int ? m['tokensUsed'] as int : null,
          rating: m['feedback'] is int ? m['feedback'] as int : null,
          attachments: atts,
          citations: cites,
        );
      }).toList();

      if (!mounted) return;
      setState(() {
        _activeConversationId = id;
        _activeTitle = (conv['title'] ?? 'Conversation').toString();
        if (conv['model'] is String && (conv['model'] as String).isNotEmpty) {
          _selectedModel = conv['model'] as String;
        }
        _messages
          ..clear()
          ..addAll(loaded.isNotEmpty
              ? loaded
              : [
                  const _ChatMessage(
                    'Empty conversation. Send a prompt below to continue.',
                    false,
                    model: 'NEXUS AI',
                  ),
                ]);
      });
      _scrollToBottom();
    } catch (err) {
      if (mounted) _showSnack('Failed to load conversation: $err');
    }
  }

  void _startNewConversation() {
    _chatService.stopActiveGeneration();
    setState(() {
      _isSending = false;
      _liveStatus = null;
      _activeConversationId = null;
      _activeTitle = 'New Conversation';
      _pendingAttachments.clear();
      _messages
        ..clear()
        ..add(
          const _ChatMessage(
            'Started a fresh workspace. Select a model or **Nexus Auto** and ask anything.',
            false,
            model: 'NEXUS AI',
          ),
        );
    });
  }

  Future<String?> _ensureConversationId() async {
    if (_activeConversationId != null) return _activeConversationId;
    if (AuthService.instance.token == null || _forceOfflineMode) return null;
    try {
      final created = await _chatService.createConversation(
        title: 'New Conversation',
        model: _selectedModel,
      );
      final id = created['id']?.toString();
      if (id != null && mounted) {
        setState(() {
          _activeConversationId = id;
          _activeTitle = (created['title'] ?? 'New Conversation').toString();
        });
      }
      return id;
    } catch (_) {
      return null;
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _showSnack(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), duration: const Duration(seconds: 2)),
    );
  }

  Future<void> _send([String? customText, _ChatMessage? retryTarget]) async {
    final text = (customText ?? _inputController.text).trim();
    if (text.isEmpty || _isSending || _uploadingAttachment) return;

    final forceOffline = _forceOfflineMode || _selectedModel == 'NEXUS ML-Core';
    final privacyCheck = _privacyShield ? SnapdragonAiService.redactSensitiveText(text) : null;
    final outboundText = (privacyCheck != null && privacyCheck.redactionCount > 0 && !forceOffline)
        ? privacyCheck.redactedText
        : text;
    if (privacyCheck != null && privacyCheck.redactionCount > 0 && !forceOffline) {
      _showSnack('Privacy Shield scrubbed ${privacyCheck.redactionCount} sensitive item(s) on-device');
    }
    final turnAttachments = retryTarget == null
        ? List<Map<String, dynamic>>.from(_pendingAttachments)
        : List<Map<String, dynamic>>.from(retryTarget.attachments);

    if (retryTarget == null) {
      _inputController.clear();
      _pendingAttachments.clear();
    }

    final convId = forceOffline ? null : await _ensureConversationId();

    setState(() {
      if (retryTarget != null) {
        _messages.remove(retryTarget);
      } else {
        _messages.add(_ChatMessage(text, true, attachments: turnAttachments));
      }
      _messages.add(
        _ChatMessage(
          '',
          false,
          model: forceOffline ? 'NEXUS ML-Core' : _selectedModel,
        ),
      );
      _isSending = true;
      _liveStatus = forceOffline
          ? 'Running on-device engine'
          : 'Connecting to $_selectedModel...';
    });
    _scrollToBottom();

    final history = _messages
        .where((m) => m.text.isNotEmpty && !m.isError)
        .take(_messages.length - 1)
        .map((m) => {'role': m.fromUser ? 'user' : 'assistant', 'content': m.text})
        .toList();

    try {
      await _chatService.sendMessage(
        message: outboundText,
        sessionId: _sessionId,
        conversationId: convId,
        history: history,
        attachments: turnAttachments,
        selectedModel: _selectedModel,
        forceOffline: forceOffline,
        useMemory: _useMemory,
        useRetrieval: _useRetrieval,
        retryOfMessageId: retryTarget?.id,
        onStatus: (status) {
          if (mounted) setState(() => _liveStatus = status);
        },
        onCitations: (cites) {
          if (mounted && _messages.isNotEmpty) {
            setState(() {
              _messages[_messages.length - 1] =
                  _messages.last.copyWith(citations: cites);
            });
          }
        },
        onSourceResolved: (source) {
          if (mounted && _messages.isNotEmpty) {
            setState(() {
              _messages[_messages.length - 1] =
                  _messages.last.copyWith(model: source);
            });
          }
        },
        onSampleIdResolved: (sampleId) {
          if (mounted && _messages.isNotEmpty) {
            setState(() {
              _messages[_messages.length - 1] =
                  _messages.last.copyWith(sampleId: sampleId);
            });
          }
        },
        onDoneMeta: (userMsgId, assistantMsgId, title) {
          if (!mounted) return;
          setState(() {
            if (title != null && title.isNotEmpty) _activeTitle = title;
            if (assistantMsgId != null && _messages.isNotEmpty) {
              _messages[_messages.length - 1] =
                  _messages.last.copyWith(id: assistantMsgId);
            }
            if (userMsgId != null && _messages.length >= 2) {
              _messages[_messages.length - 2] =
                  _messages[_messages.length - 2].copyWith(id: userMsgId);
            }
          });
        },
        onDelta: (delta) {
          if (mounted && _messages.isNotEmpty) {
            setState(() {
              _messages[_messages.length - 1] = _messages.last.copyWith(
                text: _messages.last.text + delta,
              );
            });
            _scrollToBottom();
          }
        },
      );

      if (_messages.isNotEmpty && _messages.last.text.trim().isEmpty) {
        if (mounted) {
          setState(() {
            _messages[_messages.length - 1] = _messages.last.copyWith(
              text: 'No response received from AI provider. Tap Retry or switch explicitly to On-Device Ref.',
              isError: true,
            );
          });
        }
      }

      StreakService.recordDailyVisit();
      if (convId != null) {
        _loadConversations();
      }
    } catch (err) {
      if (mounted && _messages.isNotEmpty) {
        setState(() {
          _messages[_messages.length - 1] = _messages.last.copyWith(
            text: err.toString().replaceFirst('Exception: ', ''),
            isError: true,
          );
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _isSending = false;
          _liveStatus = null;
        });
        _scrollToBottom();
      }
    }
  }

  void _retryMessage(_ChatMessage assistantMsg) {
    final idx = _messages.indexOf(assistantMsg);
    if (idx <= 0) return;
    _ChatMessage? userMsg;
    for (var i = idx - 1; i >= 0; i--) {
      if (_messages[i].fromUser) {
        userMsg = _messages[i];
        break;
      }
    }
    if (userMsg == null) return;
    _send(userMsg.text, assistantMsg);
  }

  Future<void> _submitFeedback(_ChatMessage message, int rating) async {
    final idx = _messages.indexOf(message);
    if (idx == -1) return;
    final nextRating = message.rating == rating ? 0 : rating;

    bool ok = false;
    if (_activeConversationId != null && message.id != null) {
      ok = await _chatService.submitMessageFeedback(
        conversationId: _activeConversationId!,
        messageId: message.id!,
        rating: nextRating,
      );
    } else if (message.sampleId != null && nextRating != 0) {
      ok = await _chatService.sendFeedback(
        sampleId: message.sampleId!,
        rating: nextRating,
      );
    }

    if (mounted) {
      setState(() {
        _messages[idx] = message.copyWith(
          rating: nextRating == 0 ? null : nextRating,
          clearRating: nextRating == 0,
        );
      });
      if (ok) _showSnack('Feedback saved');
    }
  }

  Future<void> _exportCurrentConversation(String format) async {
    final safeBase = _activeTitle
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '_')
        .replaceAll(RegExp(r'^_|_$'), '');
    final filename = '${safeBase.isEmpty ? 'nexus_chat' : safeBase}.$format';

    if (_activeConversationId == null) {
      final raw = format == 'json'
          ? jsonEncode({
              'title': _activeTitle,
              'messages': _messages
                  .map((m) => {'role': m.fromUser ? 'user' : 'assistant', 'content': m.text})
                  .toList(),
            })
          : '# $_activeTitle\n\n${_messages.map((m) => '### ${m.fromUser ? 'User' : 'Assistant'}\n\n${m.text}').join('\n\n---\n\n')}';
      await Clipboard.setData(ClipboardData(text: raw));
      final saved = await FileTransferService.instance.saveTextExport(
        filename: filename,
        content: raw,
      );
      _showSnack(saved.saved ? '${saved.message} & copied' : 'Copied $format transcript to clipboard');
      return;
    }

    try {
      final exported = await _chatService.exportConversation(_activeConversationId!, format: format);
      await Clipboard.setData(ClipboardData(text: exported));
      final saved = await FileTransferService.instance.saveTextExport(
        filename: filename,
        content: exported,
      );
      _showSnack(saved.saved ? saved.message : 'Copied $format export to clipboard');
    } catch (err) {
      _showSnack('Export failed: $err');
    }
  }

  void _openAttachmentSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).brightness == Brightness.dark
          ? const Color(0xff0f172a)
          : Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Attach Context or File',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 12),
              ListTile(
                leading: const Icon(Icons.folder_open_rounded, color: _blue),
                title: const Text('Attach from NEXUS Workspace Storage'),
                subtitle: const Text('Pick an already uploaded document or code file'),
                onTap: () {
                  Navigator.pop(ctx);
                  _openWorkspaceStoragePicker();
                },
              ),
              ListTile(
                leading: const Icon(Icons.note_add_rounded, color: _blue),
                title: const Text('Attach Text or Code Snippet'),
                subtitle: const Text('Paste notes, logs, CSV, or code directly'),
                onTap: () {
                  Navigator.pop(ctx);
                  _openTextSnippetDialog();
                },
              ),
              ListTile(
                leading: const Icon(Icons.upload_file_rounded, color: _blue),
                title: const Text('Upload Local File by Path'),
                subtitle: const Text('Read & extract a file stored on device'),
                onTap: () {
                  Navigator.pop(ctx);
                  _openLocalPathDialog();
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _openWorkspaceStoragePicker() async {
    try {
      final files = await _chatService.listWorkspaceFiles();
      if (!mounted) return;
      showModalBottomSheet<void>(
        context: context,
        builder: (ctx) => SafeArea(
          child: files.isEmpty
              ? const Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('No workspace files available yet.'),
                )
              : ListView.builder(
                  shrinkWrap: true,
                  itemCount: files.length,
                  itemBuilder: (_, idx) {
                    final f = files[idx];
                    return ListTile(
                      leading: const Icon(Icons.description_rounded),
                      title: Text((f['name'] ?? 'File').toString()),
                      subtitle: Text((f['mimeType'] ?? '').toString()),
                      onTap: () {
                        setState(() {
                          _pendingAttachments.add({
                            'id': f['id'],
                            'name': f['name'] ?? 'File',
                            'mimeType': f['mimeType'] ?? 'text/plain',
                            'sizeBytes': f['sizeBytes'] ?? 0,
                          });
                        });
                        Navigator.pop(ctx);
                      },
                    );
                  },
                ),
        ),
      );
    } catch (err) {
      _showSnack('Unable to load workspace files: $err');
    }
  }

  void _openTextSnippetDialog() {
    final nameCtrl = TextEditingController(text: 'snippet.txt');
    final bodyCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Attach Text / Code'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Filename (e.g. notes.md, app.py)'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: bodyCtrl,
                maxLines: 6,
                decoration: const InputDecoration(
                  labelText: 'Content',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final nav = Navigator.of(ctx);
              setState(() => _uploadingAttachment = true);
              try {
                final att = await _chatService.uploadAttachment(
                  name: nameCtrl.text.trim().isEmpty ? 'snippet.txt' : nameCtrl.text.trim(),
                  textContent: bodyCtrl.text,
                );
                if (mounted) {
                  setState(() => _pendingAttachments.add(att));
                }
                nav.pop();
              } catch (err) {
                _showSnack('Attachment failed: $err');
              } finally {
                if (mounted) setState(() => _uploadingAttachment = false);
              }
            },
            child: const Text('Attach'),
          ),
        ],
      ),
    );
  }

  void _openLocalPathDialog() {
    final pathCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Upload Device File Path'),
        content: TextField(
          controller: pathCtrl,
          decoration: const InputDecoration(hintText: '/storage/emulated/0/Download/report.pdf'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final nav = Navigator.of(ctx);
              final p = pathCtrl.text.trim();
              if (p.isEmpty) return;
              final name = p.split(RegExp(r'[/\\]')).last;
              setState(() => _uploadingAttachment = true);
              try {
                final att = await _chatService.uploadAttachment(name: name, filePath: p);
                if (mounted) setState(() => _pendingAttachments.add(att));
                nav.pop();
              } catch (err) {
                _showSnack('Upload error: $err');
              } finally {
                if (mounted) setState(() => _uploadingAttachment = false);
              }
            },
            child: const Text('Upload'),
          ),
        ],
      ),
    );
  }

  void _openRenameDialog(String id, String currentTitle) {
    final ctrl = TextEditingController(text: currentTitle);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename Conversation'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Title'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final next = ctrl.text.trim();
              Navigator.pop(ctx);
              if (next.isEmpty) return;
              await _chatService.updateConversation(id, title: next);
              if (_activeConversationId == id && mounted) {
                setState(() => _activeTitle = next);
              }
              await _loadConversations();
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  void _openServerConfigDialog() {
    final hostController = TextEditingController(text: ApiConfig.currentHost);
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.only(
            left: 20,
            right: 20,
            top: 20,
            bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Backend Server Host', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              TextField(
                controller: hostController,
                decoration: const InputDecoration(
                  border: OutlineInputBorder(),
                  hintText: 'localhost / 10.0.2.2 / domain.com',
                ),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () async {
                  final nav = Navigator.of(ctx);
                  await ApiConfig.setHost(hostController.text.trim());
                  nav.pop();
                  await _checkServerStatus();
                },
                child: const Text('Save & Reconnect'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bg = isDark ? _darkBg : const Color(0xfff8fafc);
    final cardBg = isDark ? const Color(0xff0f172a) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Scaffold(
      key: _scaffoldKey,
      backgroundColor: bg,
      resizeToAvoidBottomInset: true,
      drawer: _buildHistoryDrawer(cardBg, cardBorder, textPrimary, textMuted),
      appBar: AppBar(
        backgroundColor: cardBg,
        elevation: 0.5,
        leading: IconButton(
          tooltip: 'Conversations',
          icon: const Icon(Icons.menu_rounded),
          onPressed: () {
            _loadConversations();
            _scaffoldKey.currentState?.openDrawer();
          },
        ),
        title: InkWell(
          onTap: _openServerConfigDialog,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                _activeTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
              ),
              Text(
                _serverStatusText,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 10.5,
                  color: _serverOnline ? const Color(0xff10b981) : textMuted,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        actions: [
          IconButton(
            tooltip: _forceOfflineMode ? 'Switch Online' : 'Force Offline ML',
            icon: Icon(
              _forceOfflineMode ? Icons.offline_bolt_rounded : Icons.cloud_done_rounded,
              size: 20,
              color: _forceOfflineMode ? const Color(0xffa855f7) : const Color(0xff10b981),
            ),
            onPressed: () {
              setState(() {
                _forceOfflineMode = !_forceOfflineMode;
                if (_forceOfflineMode) _selectedModel = 'NEXUS ML-Core';
              });
              _checkServerStatus();
            },
          ),
          PopupMenuButton<String>(
            tooltip: 'Export & Options',
            onSelected: (val) {
              if (val == 'export_md') _exportCurrentConversation('md');
              if (val == 'export_json') _exportCurrentConversation('json');
              if (val == 'new') _startNewConversation();
              if (val == 'offline_info') OfflineMatrixSheet.show(context);
              if (val == 'snapdragon_lab') {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const SnapdragonLabScreen()),
                );
              }
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'new', child: Text('New Conversation')),
              PopupMenuItem(value: 'export_md', child: Text('Save & Copy Markdown')),
              PopupMenuItem(value: 'export_json', child: Text('Save & Copy JSON')),
              PopupMenuItem(value: 'snapdragon_lab', child: Text('Snapdragon AI Lab & Hybrid')),
              PopupMenuItem(value: 'offline_info', child: Text('Offline Capabilities Matrix')),
            ],
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              child: NexusConnectivityBanner(onRetry: _checkServerStatus),
            ),
            // Model & Memory/Citations Bar
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: cardBg,
                border: Border(bottom: BorderSide(color: cardBorder, width: 1)),
              ),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    ..._modelOptions.map((opt) {
                      final id = opt['id'] ?? 'auto';
                      final label = opt['label'] ?? id;
                      final selected = id == _selectedModel;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(label),
                          selected: selected,
                          onSelected: _isSending
                              ? null
                              : (_) {
                                  setState(() => _selectedModel = id);
                                  PreferencesService.instance.setDefaultModel(id);
                                },
                          selectedColor: _blue,
                          labelStyle: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: selected ? Colors.white : textMuted,
                          ),
                          backgroundColor: cardBg,
                          side: BorderSide(color: selected ? _blue : cardBorder),
                        ),
                      );
                    }),
                    const SizedBox(width: 4),
                    FilterChip(
                      label: const Text('Memory'),
                      selected: _useMemory,
                      onSelected: (v) => setState(() => _useMemory = v),
                      labelStyle: const TextStyle(fontSize: 11),
                    ),
                    const SizedBox(width: 6),
                    FilterChip(
                      label: const Text('Citations'),
                      selected: _useRetrieval,
                      onSelected: (v) => setState(() => _useRetrieval = v),
                      labelStyle: const TextStyle(fontSize: 11),
                    ),
                    const SizedBox(width: 6),
                    FilterChip(
                      label: const Text('Privacy Shield'),
                      selected: _privacyShield,
                      onSelected: (v) => setState(() => _privacyShield = v),
                      labelStyle: const TextStyle(fontSize: 11),
                    ),
                  ],
                ),
              ),
            ),

            // Starters when fresh
            if (_messages.length <= 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: _starters
                      .map(
                        (s) => ActionChip(
                          avatar: const Icon(Icons.auto_awesome, size: 14, color: _blue),
                          label: Text(s, overflow: TextOverflow.ellipsis),
                          onPressed: () {
                            _inputController.text = s;
                            _send(s);
                          },
                        ),
                      )
                      .toList(),
                ),
              ),

            // Message Feed
            Expanded(
              child: ListView.builder(
                controller: _scrollController,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
                itemCount: _messages.length,
                itemBuilder: (_, idx) {
                  final msg = _messages[idx];
                  final isLast = idx == _messages.length - 1;
                  return _buildMessageBubble(
                    msg,
                    isLast: isLast,
                    isGenerating: _isSending && isLast && !msg.fromUser,
                    isDark: isDark,
                    cardBg: cardBg,
                    cardBorder: cardBorder,
                    textPrimary: textPrimary,
                    textMuted: textMuted,
                  );
                },
              ),
            ),

            // Mobile-first Composer
            _composer(isDark, cardBg, cardBorder, textPrimary, textMuted),
          ],
        ),
      ),
    );
  }

  Widget _buildHistoryDrawer(
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
  ) {
    return Drawer(
      backgroundColor: cardBg,
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
              child: Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: () {
                        Navigator.pop(context);
                        _startNewConversation();
                      },
                      icon: const Icon(Icons.add_comment_rounded, size: 16),
                      label: const Text('New Chat'),
                      style: FilledButton.styleFrom(backgroundColor: _blue),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
              child: TextField(
                controller: _searchHistoryController,
                onChanged: (v) {
                  _historySearch = v;
                  _loadConversations();
                },
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Search conversations...',
                  prefixIcon: const Icon(Icons.search_rounded, size: 18),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              child: Row(
                children: [
                  ChoiceChip(
                    label: const Text('Active'),
                    selected: !_archivedView,
                    onSelected: (_) {
                      setState(() => _archivedView = false);
                      _loadConversations();
                    },
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: const Text('Archived'),
                    selected: _archivedView,
                    onSelected: (_) {
                      setState(() => _archivedView = true);
                      _loadConversations();
                    },
                  ),
                ],
              ),
            ),
            Divider(color: cardBorder, height: 1),
            Expanded(
              child: _loadingConversations
                  ? const Center(child: CircularProgressIndicator())
                  : _conversations.isEmpty
                      ? Center(
                          child: Text(
                            _archivedView
                                ? 'No archived conversations'
                                : 'No conversations yet',
                            style: TextStyle(color: textMuted, fontSize: 13),
                          ),
                        )
                      : ListView.builder(
                          itemCount: _conversations.length,
                          itemBuilder: (_, i) {
                            final c = _conversations[i];
                            final id = c['id'].toString();
                            final title = (c['title'] ?? 'Conversation').toString();
                            final pinned = c['pinned'] == true;
                            final archived = c['archived'] == true;
                            final selected = id == _activeConversationId;
                            return ListTile(
                              selected: selected,
                              selectedTileColor: _blue.withValues(alpha: 0.14),
                              leading: Icon(
                                pinned ? Icons.push_pin_rounded : Icons.chat_bubble_outline_rounded,
                                size: 18,
                                color: pinned ? Colors.amber : textMuted,
                              ),
                              title: Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(color: textPrimary, fontSize: 13.5, fontWeight: FontWeight.w600),
                              ),
                              subtitle: Text(
                                '${c['_count']?['messages'] ?? 0} messages',
                                style: TextStyle(color: textMuted, fontSize: 11),
                              ),
                              onTap: () => _selectConversation(id),
                              trailing: PopupMenuButton<String>(
                                onSelected: (action) async {
                                  if (action == 'rename') _openRenameDialog(id, title);
                                  if (action == 'archive') {
                                    await _chatService.updateConversation(id, archived: !archived);
                                    await _loadConversations();
                                  }
                                  if (action == 'delete') {
                                    await _chatService.deleteConversation(id);
                                    if (_activeConversationId == id) _startNewConversation();
                                    await _loadConversations();
                                  }
                                },
                                itemBuilder: (_) => [
                                  const PopupMenuItem(value: 'rename', child: Text('Rename')),
                                  PopupMenuItem(
                                    value: 'archive',
                                    child: Text(archived ? 'Restore' : 'Archive'),
                                  ),
                                  const PopupMenuItem(value: 'delete', child: Text('Delete')),
                                ],
                              ),
                            );
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMessageBubble(
    _ChatMessage message, {
    required bool isLast,
    required bool isGenerating,
    required bool isDark,
    required Color cardBg,
    required Color cardBorder,
    required Color textPrimary,
    required Color textMuted,
  }) {
    if (message.fromUser) {
      return Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.only(bottom: 12, left: 48),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: _blue,
            borderRadius: BorderRadius.circular(18),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (message.attachments.isNotEmpty) ...[
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: message.attachments
                      .map(
                        (a) => Chip(
                          materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          visualDensity: VisualDensity.compact,
                          avatar: const Icon(Icons.attach_file_rounded, size: 14),
                          label: Text((a['name'] ?? 'file').toString(), style: const TextStyle(fontSize: 11)),
                        ),
                      )
                      .toList(),
                ),
                const SizedBox(height: 6),
              ],
              SelectableText(
                message.text,
                style: const TextStyle(color: Colors.white, fontSize: 13.5, height: 1.4),
              ),
            ],
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 14, right: 16),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: message.isError ? Colors.red.withValues(alpha: 0.12) : cardBg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: message.isError ? Colors.red.withValues(alpha: 0.4) : cardBorder,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (message.model != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                message.model!,
                style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: textMuted),
              ),
            ),

          if (message.text.isEmpty && isGenerating)
            Row(
              children: [
                const SizedBox(
                  width: 15,
                  height: 15,
                  child: CircularProgressIndicator(strokeWidth: 2, color: _blue),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    _liveStatus ?? 'Generating response...',
                    style: TextStyle(fontSize: 12, color: textMuted),
                  ),
                ),
              ],
            )
          else
            SingleChildScrollView(
              scrollDirection: Axis.vertical,
              child: MarkdownBody(
                data: message.text,
                selectable: true,
                styleSheet: MarkdownStyleSheet(
                  p: TextStyle(color: textPrimary, fontSize: 13.5, height: 1.45),
                  code: TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 12,
                    backgroundColor: isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0),
                    color: _blue,
                  ),
                  tableBorder: TableBorder.all(color: cardBorder, width: 1),
                ),
              ),
            ),

          if (message.citations.isNotEmpty) ...[
            const SizedBox(height: 10),
            ExpansionTile(
              tilePadding: EdgeInsets.zero,
              dense: true,
              title: Text(
                'Sources Cited (${message.citations.length})',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: textPrimary),
              ),
              children: message.citations
                  .map(
                    (c) => ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        '${c['title'] ?? 'Source'} (${c['sourceType'] ?? 'context'})',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: textPrimary),
                      ),
                      subtitle: Text(
                        (c['snippet'] ?? '').toString(),
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 11, color: textMuted),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ],

          if (!isGenerating && message.text.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                ActionChip(
                  avatar: const Icon(Icons.copy_rounded, size: 14),
                  label: const Text('Copy', style: TextStyle(fontSize: 11)),
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: message.text));
                    _showSnack('Response copied');
                  },
                ),
                ActionChip(
                  avatar: Icon(
                    Icons.thumb_up_rounded,
                    size: 14,
                    color: message.rating == 1 ? Colors.green : textMuted,
                  ),
                  label: const Text('Good', style: TextStyle(fontSize: 11)),
                  onPressed: () => _submitFeedback(message, 1),
                ),
                ActionChip(
                  avatar: Icon(
                    Icons.thumb_down_rounded,
                    size: 14,
                    color: message.rating == -1 ? Colors.redAccent : textMuted,
                  ),
                  label: const Text('Down', style: TextStyle(fontSize: 11)),
                  onPressed: () => _submitFeedback(message, -1),
                ),
                if (isLast || message.isError)
                  ActionChip(
                    avatar: const Icon(Icons.refresh_rounded, size: 14),
                    label: const Text('Retry', style: TextStyle(fontSize: 11)),
                    onPressed: _isSending ? null : () => _retryMessage(message),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _composer(
    bool isDark,
    Color cardBg,
    Color cardBorder,
    Color textPrimary,
    Color textMuted,
  ) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
      decoration: BoxDecoration(
        color: cardBg,
        border: Border(top: BorderSide(color: cardBorder, width: 1)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_liveStatus != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6, left: 4),
              child: Text(
                _liveStatus!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11, color: textMuted),
              ),
            ),
          if (_pendingAttachments.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: _pendingAttachments
                    .map(
                      (a) => InputChip(
                        label: Text((a['name'] ?? 'file').toString(), style: const TextStyle(fontSize: 11)),
                        onDeleted: () => setState(() => _pendingAttachments.remove(a)),
                      ),
                    )
                    .toList(),
              ),
            ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              SizedBox(
                height: 44,
                width: 44,
                child: IconButton(
                  tooltip: 'Attach file or snippet',
                  onPressed: (_isSending || _uploadingAttachment) ? null : _openAttachmentSheet,
                  icon: _uploadingAttachment
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : Icon(Icons.attach_file_rounded, color: textMuted),
                ),
              ),
              Expanded(
                child: TextField(
                  controller: _inputController,
                  enabled: !_isSending,
                  minLines: 1,
                  maxLines: 5,
                  style: TextStyle(color: textPrimary, fontSize: 14),
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    hintText: _serverOnline ? 'Ask NEXUS AI...' : 'Ask NEXUS (Offline ML)...',
                    hintStyle: TextStyle(fontSize: 13, color: textMuted),
                    filled: true,
                    fillColor: isDark ? const Color(0xff131c2e) : const Color(0xfff8fafc),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(20),
                      borderSide: BorderSide(color: cardBorder),
                    ),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                height: 44,
                width: 44,
                child: _isSending
                    ? IconButton.filled(
                        tooltip: 'Stop generation',
                        onPressed: _chatService.stopActiveGeneration,
                        style: IconButton.styleFrom(backgroundColor: Colors.redAccent),
                        icon: const Icon(Icons.stop_rounded, color: Colors.white, size: 20),
                      )
                    : IconButton.filled(
                        tooltip: 'Send prompt',
                        onPressed: () => _send(),
                        style: IconButton.styleFrom(backgroundColor: _blue),
                        icon: const Icon(Icons.send_rounded, color: Colors.white, size: 18),
                      ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ChatMessage {
  final String? id;
  final String text;
  final bool fromUser;
  final String? model;
  final String? provider;
  final int? tokensUsed;
  final String? sampleId;
  final int? rating;
  final bool isError;
  final List<Map<String, dynamic>> attachments;
  final List<Map<String, dynamic>> citations;

  const _ChatMessage(
    this.text,
    this.fromUser, {
    this.id,
    this.model,
    this.provider,
    this.tokensUsed,
    this.sampleId,
    this.rating,
    this.isError = false,
    this.attachments = const [],
    this.citations = const [],
  });

  _ChatMessage copyWith({
    String? id,
    String? text,
    String? model,
    String? provider,
    int? tokensUsed,
    String? sampleId,
    int? rating,
    bool clearRating = false,
    bool? isError,
    List<Map<String, dynamic>>? attachments,
    List<Map<String, dynamic>>? citations,
  }) {
    return _ChatMessage(
      text ?? this.text,
      fromUser,
      id: id ?? this.id,
      model: model ?? this.model,
      provider: provider ?? this.provider,
      tokensUsed: tokensUsed ?? this.tokensUsed,
      sampleId: sampleId ?? this.sampleId,
      rating: clearRating ? null : (rating ?? this.rating),
      isError: isError ?? this.isError,
      attachments: attachments ?? this.attachments,
      citations: citations ?? this.citations,
    );
  }
}
