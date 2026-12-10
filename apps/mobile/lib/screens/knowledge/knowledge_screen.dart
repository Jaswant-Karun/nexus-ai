import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import '../../services/storage_service.dart';
import '../../theme/app_theme.dart';
import '../memory/memory_screen.dart';
import '../search/search_research_screen.dart';
import 'knowledge_graph_screen.dart';

class KnowledgeScreen extends StatefulWidget {
  const KnowledgeScreen({super.key});

  @override
  State<KnowledgeScreen> createState() => _KnowledgeScreenState();
}

class _KnowledgeScreenState extends State<KnowledgeScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final _searchCtrl = TextEditingController();
  final _qaCtrl = TextEditingController();

  List<KnowledgeDocRecord> _docs = [];
  bool _loadingDocs = true;
  String? _docsError;

  bool _uploading = false;
  double _uploadProgress = 0.0;
  String? _uploadError;
  String? _uploadNotice;
  Timer? _pollTimer;

  String _searchMode = 'hybrid';
  bool _rerank = true;
  bool _searching = false;
  String? _searchError;
  bool _hasSearched = false;
  List<KnowledgeChunkHit> _hits = [];

  bool _asking = false;
  String? _qaError;
  KnowledgeQaResult? _qaResult;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
    _loadDocuments();
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _tabController.dispose();
    _searchCtrl.dispose();
    _qaCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadDocuments() async {
    try {
      final rows = await StorageService.instance.listDocuments();
      if (!mounted) return;
      setState(() {
        _docs = rows;
        _loadingDocs = false;
        _docsError = null;
      });
      _syncPollTimer();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingDocs = false;
        _docsError = e.toString();
      });
    }
  }

  void _syncPollTimer() {
    final active = _docs.any((d) => d.status == 'PENDING' || d.status == 'PROCESSING');
    if (active && _pollTimer == null) {
      _pollTimer = Timer.periodic(const Duration(seconds: 3), (_) => _loadDocuments());
    } else if (!active) {
      _pollTimer?.cancel();
      _pollTimer = null;
    }
  }

  Future<void> _pickAndUpload({required bool fromCamera}) async {
    if (_uploading) return;
    setState(() {
      _uploadError = null;
      _uploadNotice = null;
    });

    try {
      final picked = fromCamera
          ? await StorageService.instance.captureCameraDocument()
          : await StorageService.instance.pickDeviceDocument();

      if (picked == null) {
        // Fallback sheet when native picker is unavailable (e.g., emulator without file app or desktop)
        if (mounted) _showManualTextUploadDialog();
        return;
      }

      setState(() {
        _uploading = true;
        _uploadProgress = 0.1;
      });
      final bytes = await picked.readBytes();
      await StorageService.instance.uploadDocumentBytes(
        filename: picked.name,
        bytes: bytes,
        mimeType: picked.mimeType,
        onProgress: (p) {
          if (mounted) setState(() => _uploadProgress = p);
        },
      );
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _uploadProgress = 1.0;
        _uploadNotice = 'Uploaded "${picked.name}". Automated scan & vector indexing queued.';
      });
      await _loadDocuments();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _uploadProgress = 0.0;
        _uploadError = e.toString();
      });
    }
  }

  Future<void> _showManualTextUploadDialog() async {
    final titleCtrl = TextEditingController();
    final contentCtrl = TextEditingController();
    final pathCtrl = TextEditingController();
    var submitted = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Ingest Text / Markdown / Local File', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              const SizedBox(height: 10),
              TextField(
                controller: pathCtrl,
                decoration: const InputDecoration(
                  labelText: 'Optional Local File Path',
                  hintText: '/storage/emulated/0/Download/spec.pdf',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: titleCtrl,
                decoration: const InputDecoration(
                  labelText: 'Document Title (e.g. policy.md)',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: contentCtrl,
                maxLines: 5,
                decoration: const InputDecoration(
                  labelText: 'Document Text / Markdown / JSON',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () {
                  submitted = true;
                  Navigator.pop(ctx);
                },
                child: const Text('Upload & Index'),
              ),
            ],
          ),
        ),
      ),
    );

    if (!submitted || !mounted) return;
    setState(() {
      _uploading = true;
      _uploadProgress = 0.25;
      _uploadError = null;
      _uploadNotice = null;
    });
    try {
      final pathText = pathCtrl.text.trim();
      if (pathText.isNotEmpty && File(pathText).existsSync()) {
        final f = File(pathText);
        final bytes = await f.readAsBytes();
        final name = titleCtrl.text.trim().isNotEmpty ? titleCtrl.text.trim() : f.uri.pathSegments.last;
        await StorageService.instance.uploadDocumentBytes(
          filename: name,
          bytes: bytes,
          onProgress: (p) {
            if (mounted) setState(() => _uploadProgress = p);
          },
        );
        _uploadNotice = 'Uploaded "$name" from device storage.';
      } else {
        final title = titleCtrl.text.trim().isEmpty ? 'mobile-note.md' : titleCtrl.text.trim();
        final content = contentCtrl.text.trim();
        if (content.isEmpty) {
          throw Exception('Provide a local file path or non-empty text content.');
        }
        await StorageService.instance.ingestTextDocument(title: title, content: content);
        _uploadNotice = 'Indexed "$title" into PostgreSQL & Qdrant.';
      }
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _uploadProgress = 1.0;
      });
      await _loadDocuments();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _uploadProgress = 0.0;
        _uploadError = e.toString();
      });
    }
  }

  Future<void> _retryDoc(String id) async {
    try {
      await StorageService.instance.retryDocument(id);
      await _loadDocuments();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Retry failed: $e')));
    }
  }

  Future<void> _deleteDoc(KnowledgeDocRecord doc) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Document?'),
        content: Text('Remove "${doc.title}" from PostgreSQL and clean up its Qdrant vectors?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Delete')),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await StorageService.instance.deleteDocument(doc.id);
      if (!mounted) return;
      setState(() => _docs.removeWhere((d) => d.id == doc.id));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Delete failed: $e')));
    }
  }

  Future<void> _runSearch() async {
    final q = _searchCtrl.text.trim();
    if (q.length < 2 || _searching) return;
    setState(() {
      _searching = true;
      _searchError = null;
      _hasSearched = true;
    });
    try {
      final hits = await StorageService.instance.searchDocuments(
        query: q,
        mode: _searchMode,
        rerank: _rerank,
      );
      if (!mounted) return;
      setState(() {
        _hits = hits;
        _searching = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _searching = false;
        _searchError = e.toString();
      });
    }
  }

  Future<void> _askQuestion() async {
    final q = _qaCtrl.text.trim();
    if (q.length < 2 || _asking) return;
    setState(() {
      _asking = true;
      _qaError = null;
    });
    try {
      final res = await StorageService.instance.askQuestion(
        query: q,
        mode: _searchMode,
        rerank: _rerank,
      );
      if (!mounted) return;
      setState(() {
        _qaResult = res;
        _asking = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _asking = false;
        _qaError = e.toString();
      });
    }
  }

  Color _statusColor(String status) {
    switch (status.toUpperCase()) {
      case 'INDEXED':
      case 'COMPLETED':
      case 'CLEAN':
        return AppTheme.accentEmerald;
      case 'PROCESSING':
        return AppTheme.accentCyan;
      case 'FAILED':
      case 'INFECTED':
        return Colors.redAccent;
      default:
        return Colors.amber;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Document RAG & Library', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'AI Memory',
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const MemoryScreen())),
            icon: const Icon(Icons.memory_rounded),
          ),
          IconButton(
            tooltip: 'Search & Research',
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SearchResearchScreen())),
            icon: const Icon(Icons.travel_explore_rounded),
          ),
          IconButton(
            tooltip: 'Knowledge Graph',
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const KnowledgeGraphScreen())),
            icon: const Icon(Icons.hub_rounded),
          ),
          IconButton(
            tooltip: 'Refresh Library',
            onPressed: _loadDocuments,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          labelColor: AppTheme.primaryLight,
          indicatorColor: AppTheme.primaryLight,
          tabs: const [
            Tab(icon: Icon(Icons.folder_copy_rounded), text: 'Library'),
            Tab(icon: Icon(Icons.search_rounded), text: 'Search'),
            Tab(icon: Icon(Icons.question_answer_rounded), text: 'Ask Docs'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _libraryTab(),
          _searchTab(),
          _qaTab(),
        ],
      ),
    );
  }

  Widget _libraryTab() {
    return RefreshIndicator(
      onRefresh: _loadDocuments,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Upload Action Card
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Theme.of(context).cardColor,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: Theme.of(context).dividerColor),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Upload PDF, DOCX, TXT, MD, CSV, JSON or Scan', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: _uploading ? null : () => _pickAndUpload(fromCamera: false),
                      icon: const Icon(Icons.upload_file_rounded, size: 18),
                      label: const Text('Pick Document'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _uploading ? null : () => _pickAndUpload(fromCamera: true),
                      icon: const Icon(Icons.camera_alt_rounded, size: 18),
                      label: const Text('Camera Scan'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _uploading ? null : _showManualTextUploadDialog,
                      icon: const Icon(Icons.note_add_rounded, size: 18),
                      label: const Text('Text / Path'),
                    ),
                  ],
                ),
                if (_uploading) ...[
                  const SizedBox(height: 12),
                  LinearProgressIndicator(value: _uploadProgress),
                  const SizedBox(height: 4),
                  Text('Uploading ${(100 * _uploadProgress).round()}%...', style: const TextStyle(fontSize: 11.5)),
                ],
                if (_uploadError != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.redAccent.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.redAccent.withValues(alpha: 0.4)),
                    ),
                    child: Text(_uploadError!, style: const TextStyle(fontSize: 12, color: Colors.redAccent)),
                  ),
                ],
                if (_uploadNotice != null) ...[
                  const SizedBox(height: 10),
                  Text(_uploadNotice!, style: const TextStyle(fontSize: 12, color: AppTheme.accentEmerald)),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),

          if (_loadingDocs)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_docsError != null)
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.redAccent.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_docsError!, style: const TextStyle(fontSize: 12.5)),
                  const SizedBox(height: 8),
                  OutlinedButton(onPressed: _loadDocuments, child: const Text('Retry')),
                ],
              ),
            )
          else if (_docs.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 32),
              child: Center(
                child: Text(
                  'No documents indexed yet. Upload a file or capture a scan above.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Colors.grey),
                ),
              ),
            )
          else
            for (final doc in _docs)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(color: Theme.of(context).dividerColor),
                ),
                child: ExpansionTile(
                  tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                  childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                  title: Row(
                    children: [
                      Expanded(
                        child: Text(
                          doc.title,
                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 8),
                      _pill(doc.status, _statusColor(doc.status)),
                    ],
                  ),
                  subtitle: Text(
                    '${doc.chunkCount} chunks • ${(doc.sizeBytes / 1024).toStringAsFixed(1)} KB${doc.ocrUsed ? ' • OCR' : ''}',
                    style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                  ),
                  children: [
                    if (doc.errorMessage != null && doc.errorMessage!.isNotEmpty)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Text(doc.errorMessage!, style: const TextStyle(fontSize: 11.5, color: Colors.amber)),
                        ),
                      ),
                    if (doc.jobs.isNotEmpty)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: doc.jobs
                              .map((j) => _pill('${j.jobType}: ${j.status}', _statusColor(j.status)))
                              .toList(),
                        ),
                      ),
                    const SizedBox(height: 8),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        if (doc.status == 'FAILED' || doc.status == 'PENDING')
                          TextButton.icon(
                            onPressed: () => _retryDoc(doc.id),
                            icon: const Icon(Icons.refresh_rounded, size: 16),
                            label: const Text('Retry'),
                          ),
                        TextButton.icon(
                          onPressed: () => _deleteDoc(doc),
                          icon: const Icon(Icons.delete_outline_rounded, size: 16, color: Colors.redAccent),
                          label: const Text('Delete', style: TextStyle(color: Colors.redAccent)),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
        ],
      ),
    );
  }

  Widget _searchTab() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _searchCtrl,
          onSubmitted: (_) => _runSearch(),
          decoration: InputDecoration(
            hintText: 'Search documents with hybrid RAG...',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            suffixIcon: IconButton(
              onPressed: _searching ? null : _runSearch,
              icon: const Icon(Icons.search_rounded),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final m in ['hybrid', 'semantic', 'keyword'])
              ChoiceChip(
                label: Text(m.toUpperCase(), style: const TextStyle(fontSize: 11)),
                selected: _searchMode == m,
                onSelected: (_) => setState(() => _searchMode = m),
              ),
            FilterChip(
              label: const Text('Rerank', style: TextStyle(fontSize: 11)),
              selected: _rerank,
              onSelected: (v) => setState(() => _rerank = v),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (_searching) const Center(child: Padding(padding: EdgeInsets.all(20), child: CircularProgressIndicator())),
        if (_searchError != null)
          Text(_searchError!, style: const TextStyle(fontSize: 12.5, color: Colors.redAccent)),
        if (_hasSearched && !_searching && _hits.isEmpty && _searchError == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 28),
            child: Text('No relevant chunks found.', textAlign: TextAlign.center, style: TextStyle(color: Colors.grey)),
          ),
        for (final hit in _hits)
          Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${hit.title} (chunk #${hit.chunkIndex})',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                      ),
                      _pill('${(hit.score * 100).round()}%', AppTheme.accentCyan),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(hit.text, style: const TextStyle(fontSize: 12.5, height: 1.4)),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _qaTab() {
    final res = _qaResult;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _qaCtrl,
          maxLines: 3,
          minLines: 1,
          decoration: InputDecoration(
            hintText: 'Ask a question based on your uploaded documents...',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
        const SizedBox(height: 10),
        FilledButton.icon(
          onPressed: _asking ? null : _askQuestion,
          icon: _asking
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
              : const Icon(Icons.auto_awesome_rounded),
          label: Text(_asking ? 'Generating Grounded Answer...' : 'Ask with Citations'),
        ),
        const SizedBox(height: 14),
        if (_qaError != null)
          Text(_qaError!, style: const TextStyle(fontSize: 12.5, color: Colors.redAccent)),
        if (res != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      _pill(
                        res.grounded ? 'Grounded (${res.retrievalMode})' : 'Insufficient Evidence',
                        res.grounded ? AppTheme.accentEmerald : Colors.amber,
                      ),
                      if (res.providerUsed.isNotEmpty && res.providerUsed != 'none')
                        _pill('${res.providerUsed}/${res.modelUsed}', AppTheme.primaryLight),
                    ],
                  ),
                  const SizedBox(height: 10),
                  SelectableText(res.answer, style: const TextStyle(fontSize: 13.5, height: 1.45)),
                  if (res.citations.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    const Text('Citations', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    for (var i = 0; i < res.citations.length; i++)
                      Container(
                        width: double.infinity,
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: Colors.black26,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: Theme.of(context).dividerColor),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '[${i + 1}] ${res.citations[i].title} (chunk #${res.citations[i].chunkIndex})',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 4),
                            Text(res.citations[i].text, style: const TextStyle(fontSize: 11.5)),
                          ],
                        ),
                      ),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _pill(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: color),
      ),
    );
  }
}
