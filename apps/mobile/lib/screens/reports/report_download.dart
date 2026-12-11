import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../models/report.dart';
import '../../services/report_service.dart';

class ReportDownloadScreen extends StatefulWidget {
  final ReportDetailModel report;

  const ReportDownloadScreen({super.key, required this.report});

  @override
  State<ReportDownloadScreen> createState() => _ReportDownloadScreenState();
}

class _ReportDownloadScreenState extends State<ReportDownloadScreen> {
  String _selectedFormat = 'pdf';
  bool _loading = false;
  int? _byteCount;
  String? _preview;
  String? _error;

  Future<void> _fetchExport(String format) async {
    setState(() {
      _selectedFormat = format;
      _loading = true;
      _error = null;
    });
    try {
      final bytes = await ReportService.instance.downloadExportBytes(widget.report.id, format: format);
      final previewText = format == 'pdf'
          ? 'Valid PDF binary generated (${bytes.length} bytes, header="${ascii.decode(bytes.take(8).toList(), allowInvalid: true)}").'
          : utf8.decode(bytes, allowMalformed: true);
      if (!mounted) return;
      setState(() {
        _byteCount = bytes.length;
        _preview = previewText;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Export Report')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(widget.report.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              FilledButton.icon(
                onPressed: _loading ? null : () => _fetchExport('pdf'),
                icon: const Icon(Icons.picture_as_pdf_rounded, size: 18),
                label: const Text('Generate PDF'),
              ),
              OutlinedButton.icon(
                onPressed: _loading ? null : () => _fetchExport('md'),
                icon: const Icon(Icons.description_outlined, size: 18),
                label: const Text('Markdown'),
              ),
              OutlinedButton.icon(
                onPressed: _loading ? null : () => _fetchExport('json'),
                icon: const Icon(Icons.data_object_rounded, size: 18),
                label: const Text('JSON'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading) const Center(child: CircularProgressIndicator()),
          if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
          if (_preview != null) ...[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Format: ${_selectedFormat.toUpperCase()} (${_byteCount ?? 0} bytes)'),
                if (_selectedFormat != 'pdf')
                  TextButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: _preview!));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Copied export to clipboard')),
                      );
                    },
                    icon: const Icon(Icons.copy, size: 16),
                    label: const Text('Copy'),
                  ),
              ],
            ),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.black26,
                borderRadius: BorderRadius.circular(12),
              ),
              child: SelectableText(
                _preview!,
                style: const TextStyle(fontFamily: 'monospace', fontSize: 11.5),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
