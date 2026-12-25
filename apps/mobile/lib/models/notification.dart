class NotificationModel {
  final String id;
  final String kind;
  final String category;
  final String title;
  final String body;
  final bool read;
  final DateTime? readAt;
  final String? entityType;
  final String? entityId;
  final String? deepLink;
  final List<String> channelsDelivered;
  final DateTime createdAt;

  const NotificationModel({
    required this.id,
    required this.kind,
    required this.category,
    required this.title,
    required this.body,
    required this.read,
    this.readAt,
    this.entityType,
    this.entityId,
    this.deepLink,
    this.channelsDelivered = const ['in_app'],
    required this.createdAt,
  });

  NotificationModel copyWith({bool? read, DateTime? readAt}) => NotificationModel(
        id: id,
        kind: kind,
        category: category,
        title: title,
        body: body,
        read: read ?? this.read,
        readAt: readAt ?? this.readAt,
        entityType: entityType,
        entityId: entityId,
        deepLink: deepLink,
        channelsDelivered: channelsDelivered,
        createdAt: createdAt,
      );

  factory NotificationModel.fromJson(Map<String, dynamic> json) {
    final rawDate = json['createdAt']?.toString();
    final parsedDate = rawDate != null ? DateTime.tryParse(rawDate) : null;
    final rawReadAt = json['readAt']?.toString();
    final parsedReadAt = rawReadAt != null ? DateTime.tryParse(rawReadAt) : null;
    final rawChannels = (json['channelsDelivered'] as List?)
            ?.map((e) => e.toString())
            .toList() ??
        const ['in_app'];

    return NotificationModel(
      id: (json['id'] ?? '').toString(),
      kind: (json['kind'] ?? 'system').toString().toLowerCase(),
      category: (json['category'] ?? json['kind'] ?? 'system').toString().toLowerCase(),
      title: (json['title'] ?? 'Notification').toString(),
      body: (json['body'] ?? '').toString(),
      read: json['read'] == true,
      readAt: parsedReadAt,
      entityType: json['entityType']?.toString(),
      entityId: json['entityId']?.toString(),
      deepLink: json['deepLink']?.toString(),
      channelsDelivered: rawChannels,
      createdAt: parsedDate ?? DateTime.now(),
    );
  }
}

class NotificationCapabilities {
  final bool inApp;
  final bool emailConfigured;
  final bool pushConfigured;
  final bool smsConfigured;
  final String? emailProvider;
  final String? pushProvider;

  const NotificationCapabilities({
    this.inApp = true,
    this.emailConfigured = false,
    this.pushConfigured = false,
    this.smsConfigured = false,
    this.emailProvider,
    this.pushProvider,
  });

  factory NotificationCapabilities.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const NotificationCapabilities();
    return NotificationCapabilities(
      inApp: json['inApp'] != false,
      emailConfigured: json['emailConfigured'] == true,
      pushConfigured: json['pushConfigured'] == true,
      smsConfigured: json['smsConfigured'] == true,
      emailProvider: json['emailProvider']?.toString(),
      pushProvider: json['pushProvider']?.toString(),
    );
  }
}

class NotificationPreferencesModel {
  final bool inAppEnabled;
  final bool emailEnabled;
  final bool pushEnabled;
  final bool smsEnabled;
  final bool workflowCompleted;
  final bool workflowFailed;
  final bool documentProcessed;
  final bool documentFailed;
  final bool systemAlerts;
  final String digestFrequency;
  final String? phoneNumber;

  const NotificationPreferencesModel({
    this.inAppEnabled = true,
    this.emailEnabled = true,
    this.pushEnabled = true,
    this.smsEnabled = false,
    this.workflowCompleted = true,
    this.workflowFailed = true,
    this.documentProcessed = true,
    this.documentFailed = true,
    this.systemAlerts = true,
    this.digestFrequency = 'instant',
    this.phoneNumber,
  });

  factory NotificationPreferencesModel.fromJson(Map<String, dynamic> json) {
    return NotificationPreferencesModel(
      inAppEnabled: json['inAppEnabled'] != false,
      emailEnabled: json['emailEnabled'] != false,
      pushEnabled: json['pushEnabled'] != false,
      smsEnabled: json['smsEnabled'] == true,
      workflowCompleted: json['workflowCompleted'] != false,
      workflowFailed: json['workflowFailed'] != false,
      documentProcessed: json['documentProcessed'] != false,
      documentFailed: json['documentFailed'] != false,
      systemAlerts: json['systemAlerts'] != false,
      digestFrequency: (json['digestFrequency'] ?? 'instant').toString(),
      phoneNumber: json['phoneNumber']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'inAppEnabled': inAppEnabled,
        'emailEnabled': emailEnabled,
        'pushEnabled': pushEnabled,
        'smsEnabled': smsEnabled,
        'workflowCompleted': workflowCompleted,
        'workflowFailed': workflowFailed,
        'documentProcessed': documentProcessed,
        'documentFailed': documentFailed,
        'systemAlerts': systemAlerts,
        'digestFrequency': digestFrequency,
        'phoneNumber': phoneNumber,
      };

  NotificationPreferencesModel copyWith({
    bool? inAppEnabled,
    bool? emailEnabled,
    bool? pushEnabled,
    bool? smsEnabled,
    bool? workflowCompleted,
    bool? workflowFailed,
    bool? documentProcessed,
    bool? documentFailed,
    bool? systemAlerts,
    String? digestFrequency,
    String? phoneNumber,
  }) {
    return NotificationPreferencesModel(
      inAppEnabled: inAppEnabled ?? this.inAppEnabled,
      emailEnabled: emailEnabled ?? this.emailEnabled,
      pushEnabled: pushEnabled ?? this.pushEnabled,
      smsEnabled: smsEnabled ?? this.smsEnabled,
      workflowCompleted: workflowCompleted ?? this.workflowCompleted,
      workflowFailed: workflowFailed ?? this.workflowFailed,
      documentProcessed: documentProcessed ?? this.documentProcessed,
      documentFailed: documentFailed ?? this.documentFailed,
      systemAlerts: systemAlerts ?? this.systemAlerts,
      digestFrequency: digestFrequency ?? this.digestFrequency,
      phoneNumber: phoneNumber ?? this.phoneNumber,
    );
  }
}
