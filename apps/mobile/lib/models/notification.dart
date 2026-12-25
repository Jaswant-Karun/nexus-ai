class NotificationModel {
  final String id;
  final String kind;
  final String title;
  final String body;
  final bool read;
  final DateTime createdAt;

  const NotificationModel({
    required this.id,
    required this.kind,
    required this.title,
    required this.body,
    required this.read,
    required this.createdAt,
  });

  NotificationModel copyWith({bool? read}) => NotificationModel(
        id: id,
        kind: kind,
        title: title,
        body: body,
        read: read ?? this.read,
        createdAt: createdAt,
      );

  factory NotificationModel.fromJson(Map<String, dynamic> json) {
    final rawDate = json['createdAt']?.toString();
    final parsedDate = rawDate != null ? DateTime.tryParse(rawDate) : null;
    return NotificationModel(
      id: (json['id'] ?? '').toString(),
      kind: (json['kind'] ?? 'system').toString().toLowerCase(),
      title: (json['title'] ?? 'Notification').toString(),
      body: (json['body'] ?? '').toString(),
      read: json['read'] == true,
      createdAt: parsedDate ?? DateTime.now(),
    );
  }
}
