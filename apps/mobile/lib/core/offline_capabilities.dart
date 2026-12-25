class CapabilityEntry {
  final String title;
  final String detail;
  final bool worksOffline;

  const CapabilityEntry({
    required this.title,
    required this.detail,
    required this.worksOffline,
  });
}

/// Authoritative matrix separating genuine on-device offline features
/// from capabilities that require a live NEXUS AI backend connection.
class OfflineCapabilities {
  const OfflineCapabilities._();

  static const List<CapabilityEntry> matrix = [
    CapabilityEntry(
      title: 'On-Device Deterministic Reference (ML-Core)',
      detail:
          'Local keyword & N-gram reference templates (pronouns, algorithms, REST design, math derivations). Explicitly NOT a live LLM.',
      worksOffline: true,
    ),
    CapabilityEntry(
      title: 'On-Device PII Redaction & Chunk Pre-Filtering',
      detail:
          'Strips Bearer tokens, API keys, emails, and phone numbers locally and chunks documents before cloud sync.',
      worksOffline: true,
    ),
    CapabilityEntry(
      title: 'Qualcomm Snapdragon Hexagon NPU Bridge (Genie / QNN)',
      detail:
          'Probes Snapdragon SoC, RAM & QNN/Genie native libs; executes on NPU only when verified hardware and compiled AI Hub assets are provisioned.',
      worksOffline: true,
    ),
    CapabilityEntry(
      title: 'Cached Session Profile & Local Preferences',
      detail:
          'Read locally stored profile metadata, theme mode, environment host presets, and daily check-in streaks.',
      worksOffline: true,
    ),
    CapabilityEntry(
      title: 'Biometric Device Unlock',
      detail:
          'Device fingerprint/Face ID prompt works offline; rotating the stored refresh token requires server connectivity.',
      worksOffline: true,
    ),
    CapabilityEntry(
      title: 'Multi-Model Cloud & Ollama Chat Streaming',
      detail:
          'Live token streaming, memory retrieval, RAG citations, and conversation sync require Web BFF / AI Service.',
      worksOffline: false,
    ),
    CapabilityEntry(
      title: '14 Autonomous Agents & AWSE Problem Understanding',
      detail:
          'Adaptive DAG synthesis, multi-agent critique/validation, and execution monitoring run server-side.',
      worksOffline: false,
    ),
    CapabilityEntry(
      title: 'Visual Workflow Automation & Approvals',
      detail:
          'DAG execution, branching, cron schedules, and human approval gates require backend connectivity.',
      worksOffline: false,
    ),
    CapabilityEntry(
      title: 'Document Upload, OCR & Hybrid Vector RAG',
      detail:
          'File scanning, chunking, embeddings, Qdrant search, and cited Q&A require server storage and vector indexes.',
      worksOffline: false,
    ),
    CapabilityEntry(
      title: 'Projects, Reports, Notifications, Tokens & Admin',
      detail:
          'Workspace persistence, PDF export generation, live alerts, API key vault, and RBAC administration require PostgreSQL.',
      worksOffline: false,
    ),
  ];

  static List<CapabilityEntry> get offlineOnly =>
      matrix.where((e) => e.worksOffline).toList(growable: false);

  static List<CapabilityEntry> get networkRequired =>
      matrix.where((e) => !e.worksOffline).toList(growable: false);
}
