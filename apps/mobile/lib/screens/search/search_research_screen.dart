import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../services/search_service.dart';
import '../../theme/app_theme.dart';

class SearchResearchScreen extends StatefulWidget {
  const SearchResearchScreen({super.key});

  @override
  State<SearchResearchScreen> createState() => _SearchResearchScreenState();
}

class _SearchResearchScreenState extends State<SearchResearchScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final _queryCtrl = TextEditingController();
  String _mode = 'all';
  String _depth = 'standard';

  bool _loading = false;
  String? _error;
  MobileSearchResponse? _searchResponse;
  MobileResearchReport? _researchReport;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    _queryCtrl.dispose();
    super.dispose();
  }

  Future<void> _executeSearch() async {
    final q = _queryCtrl.text.trim();
    if (q.length < 2) {
      setState(() => _error = 'Enter at least 2 characters to search.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await SearchResearchService.instance.search(q, mode: _mode);
      if (!mounted) return;
      setState(() {
        _searchResponse = res;
        _loading = false;
        _tabController.animateTo(0);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _executeResearch() async {
    final q = _queryCtrl.text.trim();
    if (q.length < 2) {
      setState(() => _error = 'Enter a topic (min 2 characters) for research synthesis.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final report = await SearchResearchService.instance.research(
        q,
        mode: _mode,
        depth: _depth,
      );
      if (!mounted) return;
      setState(() {
        _researchReport = report;
        _searchResponse = MobileSearchResponse(
          query: report.topic,
          mode: _mode,
          providerStatus: report.providerStatus,
          duplicatesRemoved: 0,
          invalidUrlsRejected: 0,
          latencyMs: 0,
          results: report.citations,
          evidence: report.evidence,
        );
        _loading = false;
        _tabController.animateTo(1);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  void _openCitationSheet(MobileSearchSource src) {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppTheme.primaryLight.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text('[${src.citationIndex}] ${src.domain}',
                        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
                  ),
                  const Spacer(),
                  Text(src.publishedAt ?? 'Date not reported', style: const TextStyle(fontSize: 11)),
                ],
              ),
              const SizedBox(height: 10),
              Text(src.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
              const SizedBox(height: 8),
              SelectableText(src.url, style: const TextStyle(fontSize: 12, color: Colors.lightBlueAccent)),
              const SizedBox(height: 10),
              Text(src.snippet, style: const TextStyle(fontSize: 12.5, height: 1.4)),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: () {
                        Clipboard.setData(ClipboardData(text: src.url));
                        Navigator.pop(ctx);
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Citation URL copied to clipboard')),
                        );
                      },
                      icon: const Icon(Icons.copy_rounded, size: 16),
                      label: const Text('Copy Link'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Search & Grounded Research', style: TextStyle(fontWeight: FontWeight.w800)),
        bottom: TabBar(
          controller: _tabController,
          labelColor: AppTheme.primaryLight,
          indicatorColor: AppTheme.primaryLight,
          tabs: const [
            Tab(icon: Icon(Icons.travel_explore_rounded), text: 'Sources'),
            Tab(icon: Icon(Icons.science_rounded), text: 'Research Brief'),
          ],
        ),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 6),
            child: Column(
              children: [
                TextField(
                  controller: _queryCtrl,
                  onSubmitted: (_) => _executeSearch(),
                  decoration: const InputDecoration(
                    hintText: 'Ask a research question or search sources...',
                    prefixIcon: Icon(Icons.search_rounded),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 8),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final m in const ['all', 'workspace', 'external', 'semantic'])
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
                            label: Text(m),
                            selected: _mode == m,
                            onSelected: (_) => setState(() => _mode = m),
                          ),
                        ),
                      DropdownButton<String>(
                        value: _depth,
                        underline: const SizedBox.shrink(),
                        items: const [
                          DropdownMenuItem(value: 'brief', child: Text('Brief')),
                          DropdownMenuItem(value: 'standard', child: Text('Standard')),
                          DropdownMenuItem(value: 'deep', child: Text('Deep')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _depth = v);
                        },
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _loading ? null : _executeSearch,
                        icon: const Icon(Icons.search, size: 16),
                        label: const Text('Search'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.tonalIcon(
                        onPressed: _loading ? null : _executeResearch,
                        icon: const Icon(Icons.auto_awesome, size: 16),
                        label: const Text('Research Brief'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          if (_error != null)
            Container(
              margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.redAccent.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  Expanded(child: Text(_error!, style: const TextStyle(fontSize: 12, color: Colors.redAccent))),
                  TextButton(onPressed: _executeSearch, child: const Text('Retry')),
                ],
              ),
            ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : TabBarView(
                    controller: _tabController,
                    children: [
                      _buildSourcesTab(),
                      _buildResearchTab(),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildSourcesTab() {
    if (_searchResponse == null) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Run a search to inspect normalized sources, metadata, and extracted evidence.', textAlign: TextAlign.center),
        ),
      );
    }
    final resp = _searchResponse!;
    if (resp.results.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(resp.warning ?? 'No verified sources matched your query.', textAlign: TextAlign.center),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: resp.results.length + (resp.warning != null ? 1 : 0),
      itemBuilder: (_, idx) {
        if (resp.warning != null && idx == 0) {
          return Card(
            color: Colors.amber.withValues(alpha: 0.12),
            margin: const EdgeInsets.only(bottom: 10),
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Text(resp.warning!, style: const TextStyle(fontSize: 12)),
            ),
          );
        }
        final r = resp.results[resp.warning != null ? idx - 1 : idx];
        final matches = resp.evidence.where((e) => e.citationIndex == r.citationIndex);
        final ev = matches.isEmpty ? null : matches.first;
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    Chip(label: Text('[${r.citationIndex}] ${r.sourceType.toUpperCase()}', style: const TextStyle(fontSize: 10)), visualDensity: VisualDensity.compact),
                    Chip(label: Text(r.domain, style: const TextStyle(fontSize: 10)), visualDensity: VisualDensity.compact),
                    Chip(label: Text(r.publishedAt ?? 'Date not reported', style: const TextStyle(fontSize: 10)), visualDensity: VisualDensity.compact),
                  ],
                ),
                const SizedBox(height: 6),
                InkWell(
                  onTap: () => _openCitationSheet(r),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(r.title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
                      ),
                      const Icon(Icons.open_in_new_rounded, size: 16),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                Text(r.snippet, style: const TextStyle(fontSize: 12.5, height: 1.4)),
                if (ev != null)
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    title: const Text('Extracted Evidence', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Text('"${ev.quote}"', style: const TextStyle(fontSize: 12, fontStyle: FontStyle.italic)),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildResearchTab() {
    if (_researchReport == null) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Tap "Research Brief" to synthesize retrieved facts, assumptions, model analysis, and citations.', textAlign: TextAlign.center),
        ),
      );
    }
    final rep = _researchReport!;
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('SUMMARY', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, letterSpacing: 1)),
                const SizedBox(height: 6),
                Text(rep.summary, style: const TextStyle(fontSize: 13, height: 1.45)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('RETRIEVED FACTS (${rep.retrievedFacts.length})',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xff10b981))),
                const SizedBox(height: 8),
                if (rep.retrievedFacts.isEmpty)
                  const Text('No verified retrieved facts available.', style: TextStyle(fontSize: 12))
                else
                  for (final f in rep.retrievedFacts)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 6,
                        children: [
                          Text('• ${f.statement}', style: const TextStyle(fontSize: 12.5)),
                          for (final idx in f.citationIndices)
                            ActionChip(
                              label: Text('[$idx]', style: const TextStyle(fontSize: 10.5)),
                              visualDensity: VisualDensity.compact,
                              onPressed: () {
                                final matches = rep.citations.where((c) => c.citationIndex == idx);
                                if (matches.isNotEmpty) _openCitationSheet(matches.first);
                              },
                            ),
                        ],
                      ),
                    ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('ASSUMPTIONS & GAPS (${rep.assumptions.length})',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.amber)),
                const SizedBox(height: 6),
                for (final a in rep.assumptions)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text('• $a', style: const TextStyle(fontSize: 12.5)),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('MODEL-GENERATED ANALYSIS (${rep.analysisMode})',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.indigoAccent)),
                const SizedBox(height: 6),
                Text(rep.modelSynthesis, style: const TextStyle(fontSize: 12.5, height: 1.45)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('CITATIONS (${rep.citations.length})',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                const SizedBox(height: 6),
                for (final c in rep.citations)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: CircleAvatar(radius: 13, child: Text('${c.citationIndex}', style: const TextStyle(fontSize: 11))),
                    title: Text(c.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5)),
                    subtitle: Text('${c.domain} • ${c.publishedAt ?? "Date not reported"}', style: const TextStyle(fontSize: 11)),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => _openCitationSheet(c),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
